param(
    [string]$Apk,
    [string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk",
    [string]$HomeDir = "$env:LOCALAPPDATA\WarehouseTSD"
)
$ErrorActionPreference = 'Stop'
$adb = Join-Path $Sdk 'platform-tools\adb.exe'
$emulator = Join-Path $Sdk 'emulator\emulator.exe'
$image = Join-Path $HomeDir 'x86_64'
$env:ANDROID_HOME = $Sdk
$env:ANDROID_AVD_HOME = Join-Path $HomeDir 'avd'
$avd = Join-Path $env:ANDROID_AVD_HOME 'WarehouseTSD.avd'
$serial = 'emulator-5580'
if (!(Test-Path "$image\system.img")) { throw "Missing Android 34 x86_64 image in $image" }
if (!$Apk) { $Apk = Join-Path $HomeDir 'SAT-warehouse.apk' }
$Apk = (Resolve-Path -LiteralPath $Apk).Path
New-Item -ItemType Directory -Force -Path $avd | Out-Null
if (!(Test-Path "$avd\config.ini")) {
    @"
avd.ini.encoding=UTF-8
path=$avd
target=android-34
"@ | Set-Content "$env:ANDROID_AVD_HOME\WarehouseTSD.ini" -Encoding ascii
    @"
AvdId=WarehouseTSD
avd.ini.displayname=WarehouseTSD
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=2
hw.ramSize=2048
hw.lcd.width=540
hw.lcd.height=960
hw.lcd.density=240
hw.keyboard=yes
hw.mainKeys=no
hw.camera.back=none
hw.camera.front=none
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
disk.dataPartition.size=3G
image.sysdir.1=$image\
tag.id=default
tag.display=Default
"@ | Set-Content "$avd\config.ini" -Encoding ascii
}
if (!(& $adb devices | Select-String "^$serial\s")) {
    $options = @('-avd','WarehouseTSD','-port','5580','-no-snapshot','-no-audio','-no-boot-anim')
    $options += @('-no-window','-timezone','Europe/Bucharest')
    $proc = Start-Process -FilePath $emulator -ArgumentList $options -WindowStyle Hidden -PassThru -RedirectStandardOutput "$HomeDir\emulator.log" -RedirectStandardError "$HomeDir\emulator-error.log"
}
$deadline = (Get-Date).AddMinutes(4)
do {
    Start-Sleep -Seconds 2
    if (($proc -and $proc.HasExited) -or (Get-Date) -gt $deadline) {
        Get-Content "$HomeDir\emulator.log" -Tail 12
        Get-Content "$HomeDir\emulator-error.log" -Tail 6
        throw 'Android did not start'
    }
} until ((& $adb devices | Select-String "^$serial\s+device") -and ((& $adb -s $serial shell getprop sys.boot_completed) -eq '1'))
if ((& $adb -s $serial emu avd name)[0].Trim() -ne 'WarehouseTSD') { throw 'Wrong AVD' }
if ($Apk) {
    & $adb -s $serial install -r $Apk
    if ($LASTEXITCODE) { throw 'Installation failed' }
}
& $adb -s $serial shell settings put system screen_off_timeout 1800000
& $adb -s $serial shell settings put secure show_ime_with_hard_keyboard 1
& $adb -s $serial shell input keyevent KEYCODE_WAKEUP
& $adb -s $serial shell wm dismiss-keyguard
& $adb -s $serial shell am start -W -n ua.sat.tsd.warehouse/ua.sat.tsd.Main
if ($LASTEXITCODE) { throw 'Cannot start SAT. Supply -Apk with the test build.' }
$url = 'http://127.0.0.1:8765/test'
function Test-WarehouseBridge {
    try {
        return (Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2).Content.Contains('/js/tsd.js')
    } catch { return $false }
}
if (!(Test-WarehouseBridge)) {
    $bridge = Start-Process -FilePath 'python.exe' -ArgumentList '-B','tools/tsd_bridge.py' -WorkingDirectory (Split-Path -Parent $PSScriptRoot) -WindowStyle Hidden -PassThru -RedirectStandardOutput "$HomeDir\bridge.log" -RedirectStandardError "$HomeDir\bridge-errors.log"
    for ($i=0; $i -lt 10 -and !$bridge.HasExited; $i++) {
        Start-Sleep -Milliseconds 500
        if (Test-WarehouseBridge) { break }
    }
    if ($bridge.HasExited -or !(Test-WarehouseBridge)) { throw "Bridge unavailable. Check $HomeDir\bridge-errors.log" }
    Write-Output "Bridge PID $($bridge.Id)"
}
Write-Output $url
