$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
 npm ci --ignore-scripts --no-audit --no-fund
 if($LASTEXITCODE){throw 'npm ci'}
 $id='com.sunjooan.sj-controller.sdPlugin'
 Copy-Item node_modules/ws/LICENSE "$id/LICENSE-ws.txt"
 ./node_modules/.bin/esbuild streamdeck.cjs --bundle --platform=node --target=node20 --outfile="$id/plugin.js" --external:bufferutil --external:utf-8-validate
 if($LASTEXITCODE){throw 'bundle'}
 ./node_modules/.bin/streamdeck pack $id -o . --force
 if($LASTEXITCODE){throw 'pack'}
} finally { Pop-Location }
