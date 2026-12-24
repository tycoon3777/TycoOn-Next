import { exec, toast } from '../../kernelsu.js'
import { getBootHwFp, getDeviceHwid, loadSavedLicense, saveLicense, verifyLicenseKey } from '../../tycoon-license.js'

import { whichCurrentPage } from '../navbar.js'
import { getStrings } from '../pageLoader.js'

let rzState = {
  actuallyWorking: 0,
  expectedWorking: 0
}

async function _getTycoOnState() {
  let stateCmd = await exec('/system/bin/cat /data/adb/rezygisk/state.json')
  if (stateCmd.errno !== 0) {
    return null
  }

  try {
    return JSON.parse(stateCmd.stdout)
  } catch {
    return null
  }
}

async function _getVersion() {
  let moduleProp = await exec('cat /data/adb/modules/tycoon_next/module.prop')
  if (moduleProp.errno !== 0) {
    return '???'
  }

  let version = '???'
  moduleProp.stdout.split('\n').forEach((line) => {
    if (line.startsWith('version=')) version = line.split('=')[1].trim()
  })

  return version
}

async function _getKernelString() {
  const unameCmd = await exec('/system/bin/uname -r')
  if (unameCmd.errno !== 0 || !unameCmd.stdout) return '???'
  return unameCmd.stdout.trim()
}

async function _getAndroidVersion() {
  const androidVersionCmd = await exec('/system/bin/getprop ro.build.version.release')
  if (androidVersionCmd.errno !== 0 || !androidVersionCmd.stdout) return '???'
  return androidVersionCmd.stdout.trim()
}

async function _updateDynamicElement(firstRun, state, strings) {
  const info_card = document.getElementById('info_card')
  const rz_state = document.getElementById('rz_state')
  const rz_icon_state = document.getElementById('rz_icon_state')
  const zygote_class = document.getElementById('zygote_class')

  const zygote_divs = [
    document.getElementById('zygote64'),
    document.getElementById('zygote32')
  ]

  const zygote_status_divs = [
    document.getElementById('zygote64_status'),
    document.getElementById('zygote32_status')
  ]

  zygote_divs.forEach((d) => { if (d) d.style.display = 'none' })
  if (info_card) info_card.classList.remove('tyc-status-ok', 'tyc-status-warn', 'tyc-status-err')

  if (state == null) {
    rz_state.innerHTML = strings.unknown
    rz_icon_state.innerHTML = '<img src="assets/mark.svg" alt="">'
    if (info_card) info_card.classList.add('tyc-status-err')
    if (zygote_class) zygote_class.style.display = 'none'
    loading_screen.style.display = 'none'
    return
  }

  if (firstRun) {
    rzState.expectedWorking = state.zygote === undefined
      ? 0
      : (state.zygote['64'] !== undefined ? 1 : 0) + (state.zygote['32'] !== undefined ? 1 : 0)
  }

  if (state.zygote && state.zygote['64'] !== undefined) {
    const zygote64 = state.zygote['64']
    zygote_divs[0].style.display = 'block'
    switch (zygote64) {
      case 1:
        zygote_status_divs[0].innerHTML = strings.info.zygote.injected
        if (firstRun) rzState.actuallyWorking++
        break
      case 0:
        zygote_status_divs[0].innerHTML = strings.info.zygote.notInjected
        break
      default:
        zygote_status_divs[0].innerHTML = strings.info.zygote.unknown
    }
  }

  if (state.zygote && state.zygote['32'] !== undefined) {
    const zygote32 = state.zygote['32']
    zygote_divs[1].style.display = 'block'
    switch (zygote32) {
      case 1:
        zygote_status_divs[1].innerHTML = strings.info.zygote.injected
        if (firstRun) rzState.actuallyWorking++
        break
      case 0:
        zygote_status_divs[1].innerHTML = strings.info.zygote.notInjected
        break
      default:
        zygote_status_divs[1].innerHTML = strings.info.zygote.unknown
    }
  }

  if (rzState.expectedWorking === 0 || rzState.actuallyWorking === 0) {
    rz_state.innerHTML = strings.status.notWorking
    if (info_card) info_card.classList.add('tyc-status-err')
    if (zygote_class) zygote_class.style.display = 'none'
  } else if (rzState.expectedWorking === rzState.actuallyWorking) {
    rz_state.innerHTML = strings.status.ok
    if (info_card) info_card.classList.add('tyc-status-ok')
    rz_icon_state.innerHTML = '<img src="assets/tick.svg" alt="">'
  } else {
    rz_state.innerHTML = strings.status.partially
    if (info_card) info_card.classList.add('tyc-status-warn')
    rz_icon_state.innerHTML = '<img src="assets/warn.svg" alt="">'
  }

  if (state.zygote === undefined && zygote_class) {
    zygote_class.style.display = 'none'
  }
}

async function _setupLicenseCard() {
  const card = document.getElementById('tyc_license_card')
  const badge = document.getElementById('tyc_license_badge')
  const hwidEl = document.getElementById('tyc_hwid_text')
  const copyBtn = document.getElementById('tyc_copy_hwid_btn')
  const form = document.getElementById('tyc_license_form')
  const input = document.getElementById('tyc_key_input')
  const unlockBtn = document.getElementById('tyc_unlock_btn')
  const msg = document.getElementById('tyc_license_msg')
  if (!card || !hwidEl) return

  const hwid = await getDeviceHwid()
  hwidEl.textContent = hwid

  const applyUnlockedUI = () => {
    card.classList.add('unlocked')
    badge.className = 'tyc-badge tyc-badge-ok'
    badge.textContent = 'Unlocked'
    form.style.display = 'none'
    msg.textContent = 'License verified for this device. TycoOn Next is active.'
  }

  const saved = await loadSavedLicense(hwid)
  if (saved.unlocked) {
    applyUnlockedUI()
    const bootFp = await getBootHwFp()
    if (bootFp) {
      exec(`mkdir -p /data/adb/tycoon_next && printf '%s' '${bootFp}' > /data/adb/tycoon_next/hw_fp.lock && chmod 600 /data/adb/tycoon_next/hw_fp.lock`).catch(() => {})
    }
  }

  copyBtn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(hwid)
    } catch {
      const tmp = document.createElement('textarea')
      tmp.value = hwid
      document.body.appendChild(tmp)
      tmp.select()
      document.execCommand('copy')
      tmp.remove()
    }
    toast(`Copied HWID: ${hwid}`)
  }

  unlockBtn.onclick = async () => {
    const key = (input.value || '').trim()
    if (!key) {
      msg.textContent = 'Please paste your TYC1- unlock key.'
      return
    }
    unlockBtn.disabled = true
    unlockBtn.textContent = 'Verifying...'
    const ok = await verifyLicenseKey(hwid, key)
    if (ok) {
      const savedOk = await saveLicense(hwid, key)
      if (savedOk) {
        applyUnlockedUI()
      } else {
        msg.textContent = 'Key valid, but failed saving to /data/adb/tycoon_next.'
      }
    } else {
      msg.textContent = 'Invalid key for this Hardware ID.'
      toast('Invalid license key!')
    }
    unlockBtn.disabled = false
    unlockBtn.textContent = 'Verify & Unlock Module'
  }
}

export async function loadOnce() {}

export async function loadOnceView() {
  document.getElementById('version_code').innerHTML = await _getVersion()
  document.getElementById('kernel_version_div').innerHTML = await _getKernelString()
  document.getElementById('android_version_div').innerHTML = await _getAndroidVersion()

  const state = await _getTycoOnState()
  const strings = await getStrings(whichCurrentPage())

  let root_impl = state ? state.root : null
  if (!root_impl) root_impl = strings.unknown
  if (root_impl === 'Multiple') root_impl = strings.rootImpls.multiple

  document.getElementById('root_impl').innerHTML = root_impl

  await _updateDynamicElement(true, state, strings)
  await _setupLicenseCard()

  const bgVid = document.getElementById('tycoon_bg_video')
  if (bgVid) {
    bgVid.muted = true
    const tryPlay = () => bgVid.play().catch(() => {})
    tryPlay()
    document.addEventListener('touchstart', tryPlay, { once: true, passive: true })
    document.addEventListener('click', tryPlay, { once: true, passive: true })
  }

  loading_screen.style.display = 'none'
}

export async function onceViewAfterUpdate() {
  const state = await _getTycoOnState()
  const strings = await getStrings(whichCurrentPage())
  _updateDynamicElement(false, state, strings)
}

export async function load() {}
