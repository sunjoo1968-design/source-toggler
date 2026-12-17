$ErrorActionPreference='Stop'
$project=Join-Path $PSScriptRoot 'host/SJEditor.csproj'
$dst=Join-Path $PSScriptRoot 'com.sunjooan.sj-controller.sdPlugin'
dotnet build $project -c Release
if($LASTEXITCODE){throw 'WebView2 host build'}
foreach($name in 'SJEditor.exe','SJEditor.exe.config','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll'){
 Copy-Item "$PSScriptRoot/host/bin/Release/net48/$name" $dst -Force
}
$nuget=if($env:NUGET_PACKAGES){$env:NUGET_PACKAGES}else{"$env:USERPROFILE/.nuget/packages"}
foreach($f in 'LICENSE','NOTICE'){Copy-Item "$nuget/microsoft.web.webview2/1.0.4402.50/$f.txt" "$dst/WebView2-$f.txt" -Force}