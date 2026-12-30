param([Parameter(Mandatory)][string]$Source)
$ErrorActionPreference = 'Stop'
$sourceDir = (Resolve-Path -LiteralPath $Source).Path
$work = Join-Path $env:LOCALAPPDATA ("WarehouseTSD\build-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
foreach ($name in 'res','assets','libs','AndroidManifest.xml','build.ps1') {
    Copy-Item -LiteralPath (Join-Path $sourceDir $name) -Destination $work -Recurse
}
if (Test-Path "$work\assets\sat-publication.txt") { throw 'Use the standard source without embedded credentials.' }
Copy-Item -Path "$sourceDir\*.java" -Destination $work
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Set-TestSource([string]$file, [string]$before, [string]$after) {
    $path = Join-Path $work $file
    $content = [IO.File]::ReadAllText($path)
    if (!$content.Contains($before)) { throw "Review $file before building this SAT version." }
    [IO.File]::WriteAllText($path, $content.Replace($before, $after), $utf8)
}
# Separate application identity, isolated preferences, emulator-only display and fixed test URL.
Set-TestSource 'AndroidManifest.xml' 'package="ua.sat.tsd"' 'package="ua.sat.tsd.warehouse"'
Set-TestSource 'AndroidManifest.xml' 'android:name=".Main"' 'android:name="ua.sat.tsd.Main"'
Set-TestSource 'AndroidManifest.xml' 'android:name=".PushService"' 'android:name="ua.sat.tsd.PushService"'
Set-TestSource 'Main.java' 'getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);' 'if (!"ranchu".equals(android.os.Build.HARDWARE)) { finish(); return; }'
Set-TestSource 'Main.java' 'url=ServerProfile.clean(saved);' 'url=ServerProfile.TEST;'
Set-TestSource 'Main.java' 'void selectProfile(){' 'void selectProfile(){ if (ServerProfile.TEST.equals(url)) { note("WarehouseTSD: TEST"); return; }'
Set-TestSource 'Main.java' 'void changeProfile(String target){' 'void changeProfile(String target){ if (!ServerProfile.TEST.equals(target)) return;'
Push-Location $work
try {
    & .\build.ps1
    Copy-Item -LiteralPath "$work\SAT-debug.apk" -Destination "$env:LOCALAPPDATA\WarehouseTSD\SAT-warehouse.apk" -Force
} finally { Pop-Location }
