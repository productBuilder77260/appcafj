<?php
/**
 * Proxy de données du CAFJ.
 *
 * - garde les clés API côté serveur (jamais envoyées au navigateur) ;
 * - met les réponses en cache (fichiers) pour que le site reste rapide ;
 * - en cas de panne d'une API externe, sert la dernière réponse connue.
 *
 * Usage : data.php?r=hauteur|debit|vigilance|meteo|carte
 */
declare(strict_types=1);

$config = is_file(__DIR__ . '/config.php') ? require __DIR__ . '/config.php' : [];
$cacheDir = $config['cache_dir'] ?? (sys_get_temp_dir() . '/cafj-cache');

const STATION = 'F622000402';          // La Ferté-sous-Jouarre
const DEPARTEMENT = '77';              // Seine-et-Marne
const LAT = '48.950507';
const LON = '3.130059';

// ---------------------------------------------------------------- utilitaires

function http_get(string $url, array $headers = []): ?string
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $body = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    return ($body !== false && $code === 200) ? $body : null;
}

/**
 * Renvoie le contenu en cache s'il est frais, sinon appelle $fetch.
 * Si $fetch échoue, renvoie le cache périmé (mieux que rien).
 */
function cached(string $dir, string $key, int $ttl, callable $fetch): ?string
{
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    $file = $dir . '/' . $key . '.cache';
    if (is_file($file) && (time() - filemtime($file)) < $ttl) {
        return file_get_contents($file);
    }
    $fresh = $fetch();
    if ($fresh !== null) {
        $tmp = $file . '.' . bin2hex(random_bytes(4));
        if (@file_put_contents($tmp, $fresh) !== false) {
            @rename($tmp, $file);
        }
        return $fresh;
    }
    return is_file($file) ? file_get_contents($file) : null;
}

function fail(int $code, string $msg): never
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['error' => $msg]);
    exit;
}

function send_json(string $json, int $maxAge): never
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: public, max-age=' . $maxAge);
    echo $json;
    exit;
}

// ------------------------------------------------------------------- sources

/** Hauteur (H) ou débit (Q) de la Marne via Vigicrues. */
function fetch_marne(string $grandeur): ?string
{
    $url = 'https://www.vigicrues.gouv.fr/services/observations.json/index.php?'
        . http_build_query(['CdStationHydro' => STATION, 'GrdSerie' => $grandeur, 'FormatDate' => 'iso']);
    $raw = http_get($url, ['Accept: application/json']);
    $data = $raw ? json_decode($raw, true) : null;
    $obs = $data['Serie']['ObssHydro'] ?? null;
    if (!is_array($obs) || !$obs) {
        return null;
    }
    $points = [];
    foreach (array_slice($obs, -48) as $o) {
        if (isset($o['DtObsHydro'], $o['ResObsHydro'])) {
            $points[] = ['t' => $o['DtObsHydro'], 'v' => (float) $o['ResObsHydro']];
        }
    }
    return $points ? json_encode(['points' => $points]) : null;
}

/** Vigilance Météo-France pour le département. */
function fetch_vigilance(string $apiKey): ?string
{
    $raw = http_get(
        'https://public-api.meteofrance.fr/public/DPVigilance/v1/cartevigilance/encours',
        ['apikey: ' . $apiKey, 'Accept: application/json']
    );
    $data = $raw ? json_decode($raw, true) : null;
    $domains = $data['product']['periods'][0]['timelaps']['domain_ids'] ?? null;
    if (!is_array($domains)) {
        return null;
    }
    foreach ($domains as $d) {
        if ((string) ($d['domain_id'] ?? '') === DEPARTEMENT) {
            $items = [];
            foreach ($d['phenomenon_items'] ?? [] as $p) {
                $items[] = [
                    'id' => (string) $p['phenomenon_id'],
                    'level' => (int) $p['phenomenon_max_color_id'],
                ];
            }
            return json_encode(['max' => (int) $d['max_color_id'], 'items' => $items]);
        }
    }
    return null;
}

/** Météo actuelle + 48 h de prévisions horaires (OpenWeatherMap One Call 3.0). */
function fetch_meteo(string $apiKey): ?string
{
    $url = 'https://api.openweathermap.org/data/3.0/onecall?' . http_build_query([
        'lat' => LAT, 'lon' => LON, 'appid' => $apiKey,
        'lang' => 'fr', 'units' => 'metric', 'exclude' => 'alerts,daily,minutely',
    ]);
    $raw = http_get($url, ['Accept: application/json']);
    $data = $raw ? json_decode($raw, true) : null;
    if (!isset($data['current'], $data['hourly'])) {
        return null;
    }
    $slim = static fn(array $o): array => [
        'dt' => $o['dt'],
        'temp' => $o['temp'] ?? null,
        'feels_like' => $o['feels_like'] ?? null,
        'wind_speed' => $o['wind_speed'] ?? 0,           // m/s
        'wind_gust' => $o['wind_gust'] ?? ($o['wind_speed'] ?? 0),
        'visibility' => $o['visibility'] ?? null,         // mètres (10000 max)
        'icon' => $o['weather'][0]['icon'] ?? '01d',
        'description' => $o['weather'][0]['description'] ?? '',
    ];
    return json_encode([
        'current' => $slim($data['current']),
        'hourly' => array_map($slim, array_slice($data['hourly'], 0, 48)),
    ]);
}

/** Carte nationale de vigilance (image PNG). */
function fetch_carte(string $apiKey): ?string
{
    return http_get(
        'https://public-api.meteofrance.fr/public/DPVigilance/v1/vignettenationale-J/encours',
        ['apikey: ' . $apiKey, 'Accept: image/png']
    );
}

// ------------------------------------------------------------------- routeur

header('X-Content-Type-Options: nosniff');
$r = $_GET['r'] ?? '';

switch ($r) {
    case 'hauteur':
    case 'debit':
        $g = $r === 'hauteur' ? 'H' : 'Q';
        $out = cached($cacheDir, $r, 600, fn() => fetch_marne($g));
        $out === null ? fail(503, 'indisponible') : send_json($out, 120);

    case 'vigilance':
        $key = $config['api_alerte'] ?? '';
        $key === '' && fail(503, 'configuration');
        $out = cached($cacheDir, $r, 900, fn() => fetch_vigilance($key));
        $out === null ? fail(503, 'indisponible') : send_json($out, 300);

    case 'meteo':
        $key = $config['api_meteo'] ?? '';
        $key === '' && fail(503, 'configuration');
        $out = cached($cacheDir, $r, 900, fn() => fetch_meteo($key));
        $out === null ? fail(503, 'indisponible') : send_json($out, 300);

    case 'carte':
        $key = $config['api_alerte'] ?? '';
        $key === '' && fail(503, 'configuration');
        $out = cached($cacheDir, $r, 1800, fn() => fetch_carte($key));
        if ($out === null) {
            fail(503, 'indisponible');
        }
        header('Content-Type: image/png');
        header('Cache-Control: public, max-age=900');
        echo $out;
        exit;

    default:
        fail(400, 'ressource inconnue');
}
