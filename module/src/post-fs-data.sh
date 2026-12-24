#!/system/bin/sh

set -e

MODDIR=${0%/*}
if [ "$ZYGISK_ENABLED" ]; then
  exit 0
fi

cd "$MODDIR"

if [ "$(which magisk)" ]; then
  for file in ../*; do
    if [ -d "$file" ] && [ -d "$file/zygisk" ] && ! [ -f "$file/disable" ]; then
      if [ -f "$file/post-fs-data.sh" ]; then
        cd "$file"
        log -p i -t "zygisk-sh" "Manually trigger post-fs-data.sh for $file"

        # INFO: Don't propagate errexit
        set +e

        sh "$(realpath ./post-fs-data.sh)"

        # INFO: Re-enable errexit
        set -e

        cd "$MODDIR"
      fi
    fi
  done
fi

create_sys_perm() {
  mkdir -p $1
  chmod 555 $1
  chcon u:object_r:system_file:s0 $1
}

export TMP_PATH=/data/adb/rezygisk
rm -rf "$TMP_PATH"

create_sys_perm $TMP_PATH

# INFO: We need to cleanup the module.prop to its default state before TycoOn Next writes to it
#         so that it never duplicates the module status in there.
cp "$MODDIR/module.prop.bak" "$MODDIR/module.prop"

get_boot_hw_fp() {
  _ser=$(getprop ro.boot.serialno 2>/dev/null | tr -d '\r\n')
  [ -z "$_ser" ] && _ser=$(getprop ro.serialno 2>/dev/null | tr -d '\r\n')
  _br=$(getprop ro.product.brand 2>/dev/null | tr -d '\r\n')
  _dv=$(getprop ro.product.device 2>/dev/null | tr -d '\r\n')
  _hw=$(getprop ro.hardware 2>/dev/null | tr -d '\r\n')
  _md=$(getprop ro.product.model 2>/dev/null | tr -d '\r\n')
  _raw="TYCOON-BOOT|${_ser}|${_br}|${_dv}|${_hw}|${_md}"
  printf '%s' "$_raw" | /system/bin/sha256sum | cut -c1-16 | tr 'a-f' 'A-F'
}

set +e
TYCOON_DIR=/data/adb/tycoon_next
TYCOON_LICENSE_OK=0
if [ -s "$TYCOON_DIR/license.json" ] && grep -q "TYC1-" "$TYCOON_DIR/license.json" 2>/dev/null; then
  SAVED_HW_FP=$(cat "$TYCOON_DIR/hw_fp.lock" 2>/dev/null | tr -d '\r\n')
  SAVED_HWID=$(cat "$TYCOON_DIR/hwid.lock" 2>/dev/null | tr -d '\r\n')
  BOOT_HW_FP=$(get_boot_hw_fp)
  if [ -n "$SAVED_HW_FP" ]; then
    if [ "$SAVED_HW_FP" = "$BOOT_HW_FP" ]; then
      TYCOON_LICENSE_OK=1
    fi
  elif [ -n "$SAVED_HWID" ]; then
    # Migrate already-activated devices created before boot hw_fp.lock existed
    mkdir -p "$TYCOON_DIR"
    printf '%s' "$BOOT_HW_FP" > "$TYCOON_DIR/hw_fp.lock"
    chmod 600 "$TYCOON_DIR/hw_fp.lock"
    TYCOON_LICENSE_OK=1
  fi
fi
set -e

if [ "$TYCOON_LICENSE_OK" != "1" ]; then
  sed -i "s|^description=|description=[🔒 Locked - Open WebUI to Activate] |" "$MODDIR/module.prop"
  exit 0
fi

# INFO: Utilize the one with the biggest output, as some devices with Tango have the full list
#         in ro.product.cpu.abilist but others only have a subset there, and the full list in
#         ro.system.product.cpu.abilist
CPU_ABIS_PROP1=$(getprop ro.system.product.cpu.abilist)
CPU_ABIS_PROP2=$(getprop ro.product.cpu.abilist)

if [ "${#CPU_ABIS_PROP2}" -gt "${#CPU_ABIS_PROP1}" ]; then
  CPU_ABIS=$CPU_ABIS_PROP2
else
  CPU_ABIS=$CPU_ABIS_PROP1
fi

if [[ "$CPU_ABIS" == *"arm64-v8a"* || "$CPU_ABIS" == *"x86_64"* ]]; then
  ./bin/zygisk-ptrace64 monitor &
else
  # INFO: Device is 32-bit only

  ./bin/zygisk-ptrace32 monitor &
fi

exit 0
