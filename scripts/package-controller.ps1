param([string]$OutputDirectory,[string]$BuildDirectory,[string]$StreamDeckPackage)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$native="$root/native/camera-mix-hybrid"
if(!$BuildDirectory){$BuildDirectory="$root/.local/obs33/controller-build"}
if(!$OutputDirectory){$OutputDirectory="$root/release"}
$version=[regex]::Match((Get-Content "$native/CMakeLists.txt" -Raw),'set\(HYBRID_VERSION "([0-9.]+)"\)').Groups[1].Value
if(!$version -or !(Select-String -Path "$BuildDirectory/CMakeCache.txt" -SimpleMatch 'SJ_QA:BOOL=OFF')){throw 'Release build with SJ_QA=OFF required'}
$dll="$BuildDirectory/Release/sj-controller.dll"
if(!(Test-Path $dll) -and (Select-String -Path "$BuildDirectory/CMakeCache.txt" -Pattern '^CMAKE_BUILD_TYPE:STRING=Release$')){$dll="$BuildDirectory/sj-controller.dll"}
if((Get-Content "$root/README.md" -First 1) -ne "# SJ-Controller v$version"){throw 'README version mismatch'}
foreach($file in Get-ChildItem "$native/*" -File){if($file.LastWriteTimeUtc -gt (Get-Item $dll).LastWriteTimeUtc -and $file.Extension -in '.cpp','.hpp','.txt'){throw "Rebuild after editing $file"}}
$dir=[IO.Directory]::CreateDirectory($OutputDirectory).FullName
$zip="$dir/SJ-Controller-v$version-OBS33-win64.zip"
if(Test-Path $zip){throw 'Choose an empty output directory'}
$stage=Join-Path $BuildDirectory ("package-"+[guid]::NewGuid())
$mod="$stage/plugins/sj-controller"
New-Item -ItemType Directory "$mod/data","$stage/licenses","$stage/source/native/camera-mix-hybrid" -Force|Out-Null
Copy-Item $dll $mod
Copy-Item "$PSScriptRoot/Install-SJ33.ps1","$root/README.md" $stage
Copy-Item "$native/LICENSE","$root/vendor/LICENSE-OBS","$root/vendor/LICENSE-source-switcher" "$stage/licenses"
foreach($f in 'CMakeLists.txt','output.cpp','obs-websocket-api.h','controller.hpp','native-test.inc','picture-cache.hpp','search-popup.hpp','LICENSE'){Copy-Item "$native/$f" "$stage/source/native/camera-mix-hybrid"}
$sd="$root/streamdeck"
if(!$StreamDeckPackage){$StreamDeckPackage="$sd/com.sunjooan.sj-controller.streamDeckPlugin"}
Copy-Item -LiteralPath $StreamDeckPackage -Destination "$stage/com.sunjooan.sj-controller.streamDeckPlugin"
New-Item -ItemType Directory "$stage/source/streamdeck"|Out-Null
Copy-Item "$sd/streamdeck.cjs","$sd/build.ps1","$sd/package.json","$sd/package-lock.json" "$stage/source/streamdeck"
Copy-Item "$sd/com.sunjooan.sj-controller.sdPlugin" "$stage/source/streamdeck" -Recurse -Exclude '*.log'
[ordered]@{name='sj-controller';id='com.sunjoo.obs-link.camera-mix-hybrid';display_name='SJ-Controller';version=$version;os_arch='windows-x64';authors=@('SunjooAn');description='SunjooAn / OBS 33';urls=@{}}|ConvertTo-Json|Set-Content "$mod/data/manifest.json" -Encoding utf8NoBOM
$rows=Get-ChildItem $stage -File -Recurse|ForEach-Object {(Get-FileHash $_.FullName).Hash+'  '+[IO.Path]::GetRelativePath($stage,$_.FullName).Replace('\','/')}
$rows|Set-Content "$stage/SHA256SUMS.txt" -Encoding utf8NoBOM
[IO.Compression.ZipFile]::CreateFromDirectory($stage,$zip)
Get-FileHash $zip
