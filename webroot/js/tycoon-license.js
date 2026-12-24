import { exec, toast } from './kernelsu.js'

const TYCOON_DIR = '/data/adb/tycoon_next'
const PUBLIC_KEY_SPKI_B64 =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE5fLcJlH6WOBVs2rg9bBLRRthkhbcyUOSuGVROGm/BRINZ6OPtcWnJhXs4OrAhzRKjKyvyXMpt+fcbPpDQq23ZA=='

function b64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function b64UrlToBytes(b64url) {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/')
  while (b64.length % 4) b64 += '='
  return b64ToBytes(b64)
}

export async function getDeviceHwid() {
  const cmd = `
    _aid=$(settings get secure android_id 2>/dev/null | tr -d '\\r\\n')
    _ser=$(getprop ro.serialno 2>/dev/null | tr -d '\\r\\n')
    _br=$(getprop ro.product.brand 2>/dev/null | tr -d '\\r\\n')
    _dv=$(getprop ro.product.device 2>/dev/null | tr -d '\\r\\n')
    _hw=$(getprop ro.hardware 2>/dev/null | tr -d '\\r\\n')
    _md=$(getprop ro.product.model 2>/dev/null | tr -d '\\r\\n')
    _raw="TYCOON-NEXT|\${_aid}|\${_ser}|\${_br}|\${_dv}|\${_hw}|\${_md}"
    _hex=$(printf '%s' "$_raw" | /system/bin/sha256sum | cut -c1-12 | tr 'a-f' 'A-F')
    printf 'TNXT-%s-%s-%s' "$(printf '%s' "$_hex" | cut -c1-4)" "$(printf '%s' "$_hex" | cut -c5-8)" "$(printf '%s' "$_hex" | cut -c9-12)"
  `
  const res = await exec(cmd).catch(() => ({ errno: 1, stdout: '' }))
  const hwid = (res && res.stdout ? res.stdout.trim() : '')
  if (/^TNXT-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(hwid)) {
    return hwid
  }
  return 'TNXT-0000-0000-0000'
}

export async function verifyLicenseKey(hwid, licenseKey) {
  const normalizedHwid = (hwid || '').trim().toUpperCase()
  const trimmedKey = (licenseKey || '').trim()
  if (!normalizedHwid || !trimmedKey.startsWith('TYC1-')) return false

  try {
    const sigBytes = b64UrlToBytes(trimmedKey.slice(5))
    if (sigBytes.length !== 64) return false

    const spki = b64ToBytes(PUBLIC_KEY_SPKI_B64)
    const pubKey = await crypto.subtle.importKey(
      'spki',
      spki.buffer,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    )

    const msg = new TextEncoder().encode(normalizedHwid)
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      sigBytes.buffer,
      msg
    )
  } catch (e) {
    console.error('TycoOn ECDSA verify error:', e)
    return false
  }
}

export async function loadSavedLicense(currentHwid) {
  try {
    const res = await exec(`cat ${TYCOON_DIR}/license.json 2>/dev/null`)
    if (res.errno !== 0 || !res.stdout) return { unlocked: false, key: '' }
    const data = JSON.parse(res.stdout.trim())
    if (data.hwid === currentHwid && data.key) {
      const ok = await verifyLicenseKey(currentHwid, data.key)
      return { unlocked: ok, key: data.key }
    }
  } catch {
    // ignore
  }
  return { unlocked: false, key: '' }
}

export async function getBootHwFp() {
  const cmd = `
    _ser=$(getprop ro.boot.serialno 2>/dev/null | tr -d '\\r\\n')
    [ -z "$_ser" ] && _ser=$(getprop ro.serialno 2>/dev/null | tr -d '\\r\\n')
    _br=$(getprop ro.product.brand 2>/dev/null | tr -d '\\r\\n')
    _dv=$(getprop ro.product.device 2>/dev/null | tr -d '\\r\\n')
    _hw=$(getprop ro.hardware 2>/dev/null | tr -d '\\r\\n')
    _md=$(getprop ro.product.model 2>/dev/null | tr -d '\\r\\n')
    _raw="TYCOON-BOOT|\${_ser}|\${_br}|\${_dv}|\${_hw}|\${_md}"
    printf '%s' "$_raw" | /system/bin/sha256sum | cut -c1-16 | tr 'a-f' 'A-F'
  `
  const res = await exec(cmd).catch(() => ({ errno: 1, stdout: '' }))
  return (res && res.stdout ? res.stdout.trim() : '')
}

export async function saveLicense(hwid, key) {
  const safeHwid = hwid.trim().toUpperCase()
  const safeKey = key.trim()
  const bootFp = await getBootHwFp()
  const payload = JSON.stringify({ hwid: safeHwid, key: safeKey })
  const res = await exec(
    `mkdir -p ${TYCOON_DIR} && printf '%s' '${safeHwid}' > ${TYCOON_DIR}/hwid.lock && printf '%s' '${bootFp}' > ${TYCOON_DIR}/hw_fp.lock && printf '%s' '${payload}' > ${TYCOON_DIR}/license.json && chmod 600 ${TYCOON_DIR}/hwid.lock ${TYCOON_DIR}/hw_fp.lock ${TYCOON_DIR}/license.json`
  )
  if (res.errno === 0) {
    localStorage.setItem('/TycoOnNext/hwid', safeHwid)
    localStorage.setItem('/TycoOnNext/key', safeKey)
    toast('TycoOn Next Unlocked! Reboot to activate.')
    return true
  }
  toast('Failed to save license file!')
  return false
}
