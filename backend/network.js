const os = require('os');

const VIRTUAL_ADAPTER_PATTERN =
  /vethernet|hyper-v|virtualbox|vmware|wsl|docker|vbox|loopback|tailscale|zerotier|hamachi|tun|tap|npcap/i;

/**
 * Normalize an IP address string (strip IPv6-mapped IPv4 prefix and zone index).
 * @param {string} rawIp
 * @returns {string}
 */
function normalizeIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return '';
  let ip = rawIp.trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }
  return ip;
}

/**
 * Score a network interface candidate so physical Wi-Fi/Ethernet LAN IPs rank highest.
 * @param {string} name
 * @param {string} address
 * @returns {number}
 */
function scoreInterface(name, address) {
  let score = 0;

  if (/wi-?fi|wlan|wireless/i.test(name)) score += 50;
  else if (/eth|ethernet|en\d/i.test(name)) score += 40;

  if (VIRTUAL_ADAPTER_PATTERN.test(name)) score -= 100;

  if (address.startsWith('192.168.')) score += 30;
  else if (address.startsWith('10.')) score += 20;
  else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) score += 15;
  else if (address.startsWith('169.254.')) score -= 80; // Link-local fallback

  return score;
}

/**
 * Discover non-internal IPv4 LAN addresses on this machine.
 * @returns {{ primaryIp: string, addresses: Array<{ name: string, address: string }> }}
 */
function getLanIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        candidates.push({
          name,
          address: entry.address,
          score: scoreInterface(name, entry.address),
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const addresses = candidates.map(({ name, address }) => ({ name, address }));
  const primaryIp = addresses.length > 0 ? addresses[0].address : '127.0.0.1';

  return { primaryIp, addresses };
}

/**
 * Check whether an incoming socket/HTTP remote address originates from this host computer.
 * Prevents remote LAN viewers from impersonating the host or controlling the broadcast.
 * @param {string} rawAddress
 * @returns {boolean}
 */
function isLocalHostAddress(rawAddress) {
  const ip = normalizeIp(rawAddress);
  if (!ip) return false;
  if (ip === '127.0.0.1' || ip === '::1') return true;

  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (normalizeIp(entry.address) === ip) {
        return true;
      }
    }
  }
  return false;
}

module.exports = {
  normalizeIp,
  getLanIPv4Addresses,
  isLocalHostAddress,
};
