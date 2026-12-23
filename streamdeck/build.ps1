# SJ-Controller Pro · SunjooAn 2.2.6
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
 npm ci --ignore-scripts --no-audit --no-fund
 if($LASTEXITCODE){throw 'npm ci'}
 $id='com.sunjooan.sj-controller.sdPlugin'
 Copy-Item node_modules/ws/LICENSE "$id/LICENSE-ws.txt"
 & "$PSScriptRoot/host-build.ps1"
 node bundle.cjs
 if($LASTEXITCODE){throw 'bundle'}
 node ui-test.cjs
 if($LASTEXITCODE){throw 'editor'}
 node ui-draft.cjs
 if($LASTEXITCODE){throw 'editor draft'}
 node catalog-test.cjs
 if($LASTEXITCODE){throw 'catalog test'}
 node regression.cjs
 if($LASTEXITCODE){throw 'regression'}
 node feedback-test.cjs
 if($LASTEXITCODE){throw 'event feedback'}
 node compound-test.cjs
 if($LASTEXITCODE){throw 'compound feedback'}
 node disconnect-test.cjs
 if($LASTEXITCODE){throw 'offline feedback'}
 node verify.cjs
 if($LASTEXITCODE){throw 'integration'}
 ./node_modules/.bin/streamdeck pack $id -o . --force
 if($LASTEXITCODE){throw 'pack'}
} finally { Pop-Location }
