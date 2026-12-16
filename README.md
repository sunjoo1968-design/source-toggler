# SJ-Controller v1.1.0

SunjooAn · OBS Studio 33 Windows x64 · sj-controller

## 설치 및 기존 구성 이전

1. 방송과 녹화를 마치고 장면 모음을 내보내세요. 기존 DLL과 Lua 파일도 보관하세요. 현장 적용 전 복제한 장면 모음에서 시험하세요.
2. 기존 0.5.5 사용자는 기존 DLL이 설치된 상태에서 OBS 도구 → 스크립트의 camera-mix-hybrid.lua 등록만 해제하고 OBS를 정상 종료하세요. 파일은 보관합니다. 장면 모음별로 등록 상태를 확인하세요. Lua가 등록돼 있으면 플러그인의 제어가 대기합니다.
3. ZIP을 풀고 그 폴더에서 PowerShell로 ./Install-SJ33.ps1 을 실행해 경로를 확인하세요. OBS를 닫은 상태에서 ./Install-SJ33.ps1 -Apply 로 설치합니다. 필요 시 관리자 권한을 사용하세요. 포터블은 두 명령에 -PortableRoot "D:\OBS-Portable" 을 추가합니다. 수동 설치 시 plugins/sj-controller 폴더를 일반 설치의 %ProgramData%/obs-studio/plugins 또는 포터블의 plugins 아래에 놓습니다. 기존 camera-mix-hybrid 폴더와 중복 설치하지 마세요.
4. OBS 독 → SJ-Controller를 엽니다. 이전 출력 소스에 저장된 sunjoo_controller_v1 백업이 있으면 카메라, 그룹, 전환 설정, 단축키를 읽습니다. 백업이 없는 경우 새로 설정하세요. OBS 설정 → 단축키에서 연동 및 ME별 키와 중복 여부를 확인합니다.
5. 원복하려면 OBS를 종료한 뒤 설치 스크립트가 만든 SJ-Backup의 이전 모듈을 복원하고 이전 장면 모음을 가져옵니다. 기존 Lua는 한 번만 등록합니다.

## 1.1.0 운용 안내 · SunjooAn

1. 설정에서 ME별 연동 그룹을 독립 또는 A~D 중에서 선택하고 적용합니다. 기존 ME는 A가 기본입니다. 독에서 ME 연동을 켜면 같은 그룹만 움직입니다. 독립 ME는 해당 줄만 움직입니다. 전체 연동 단축키와 외부 all 명령은 독립 ME까지 포함합니다. 그룹에 해당 번호가 없는 ME가 있으면 전체 요청을 취소합니다.
2. 소형 버튼으로 전환합니다. 도구에서 한 줄 버튼 수, 높이, 글자 크기와 이름 표시를 조정합니다. 좁은 독에서는 열이 자동으로 줄어듭니다.
3. 도구 → 단축키 관리에서 셀을 클릭하고 키 조합을 입력합니다. Delete 또는 Backspace로 지우고 Esc로 입력을 취소합니다. 중복된 키는 주황색으로 표시합니다. 기존 OBS 키와 충돌하면 수정 후 일괄 적용합니다. ME 열을 수정하면 ME별 키가 활성화됩니다. 한 셀을 수정하면 해당 동작의 기존 조합을 새 조합 하나로 교체합니다. 여러 키 등록은 OBS 설정에서도 가능합니다.
4. 설정 적용 전 최근 구성 5개를 현재 장면 모음에 보관합니다. 도구에서 시간을 선택한 뒤 설정 복원을 누릅니다. ME 구성, 단축키, 전환과 표시 설정이 대상입니다. 외부 제어 권한과 장면 자체, 삭제한 영상·장식은 복원하지 않습니다. 장면 모음 내보내기도 유지하세요.
5. 자동 복구는 ME 장면·출력·그룹 연결 누락이 지속될 때 시도합니다. 전환 중이거나 방송 잠금, 설정 창, 교체 대기 중이면 보류합니다. 실패가 반복되면 도구 → 연결 복구 또는 입력 재지정을 이용하세요. 삭제한 실제 카메라를 임의로 대체하지 않습니다.
6. 신호 확인은 기본 경고입니다. 삭제·비활성화, 표시 항목 없음, 미디어 오류·재생 종료 및 표시 중 2초 이상 영상 크기 없음을 확인합니다. 경고를 끄거나 이상 입력 전환 차단을 선택할 수 있습니다. 누락된 입력은 항상 보호합니다. 검은 화면, 정지 화면 및 정상 크기를 출력하는 캡처보드의 케이블 단절을 판별하는 기능은 없습니다.

## Stream Deck · Windows

- 동봉한 com.sunjooan.sj-controller.streamDeckPlugin을 더블클릭합니다. Stream Deck 6.9 이상에서 SJ-Controller → 카메라 전환 동작을 버튼에 끌어 놓습니다. 대상은 ME1~8, 그룹 A~D, ALL, CUT, MIX입니다. 카메라 번호를 지정하세요.
- OBS의 SJ-Controller 독 → 도구에서 Stream Deck · 이 PC를 체크하고 적용합니다. 사용 중인 같은 Windows 계정에서만 연결하세요. 같은 PC에서 여러 OBS를 열면 하나만 연결합니다. 별도의 OBS WebSocket 서버는 필요 없습니다.
- 빨강은 대상 전체의 현재 선택, 주황은 확인 필요, OFF는 연결 없음입니다. 설정 창이 열려 있으면 외부 전환을 받지 않습니다. 같은 사용자 권한의 로컬 프로그램도 이 연결을 사용할 수 있으므로 미사용 시 끄세요.

## 외부 제어 · OBS WebSocket 5

도구에서 OBS WebSocket 외부 제어 허용을 체크하고 OBS의 WebSocket 서버도 직접 활성화하세요. 인증을 켜고 신뢰하는 네트워크에서만 사용하세요. 플러그인은 서버 설정이나 비밀번호를 바꾸지 않습니다. Stream Deck과 별개로 기본 해제입니다.

인증된 클라이언트에서 CallVendorRequest의 requestData로 다음 JSON을 보냅니다.

```json
{"vendorName":"sj-controller","requestType":"Control","requestData":{"action":"select","group":"A","camera":2}}
```

내부 requestData 예시

- {"action":"select","me":2,"camera":3} · ME2만 CAM 3으로 전환
- {"action":"select","group":"all","camera":2} · 모든 ME
- {"action":"cut"} 또는 {"action":"mix"} · 전환 방식 지정
- {"action":"status"} · ME별 카메라와 경고, 모드 및 마지막 요청 상태 확인

queued 값은 접수 번호입니다. status의 state.lastSequence와 accepted를 비교하고 state.banks에서 실제 선택을 확인하세요. MIX가 끝나기 전에는 다음 전환이 대기할 수 있습니다. 활성화된 기존 OBS 단축키 경로도 유지합니다. 예를 들어 camera_mix_hybrid.camera_2, camera_mix_hybrid.group1_camera_2, camera_mix_hybrid.me2_camera_3 입니다. 그룹 번호 1~4는 A~D입니다.


## 삭제한 ME 장면 복구

v1.0.1부터 설정 → 적용을 누르면 삭제된 ME 출력 및 입력 장면을 다시 만듭니다. 남아 있는 컨트롤러 그룹은 다시 연결합니다. 같은 이름의 별도 장면은 덮어쓰지 않습니다. 직접 삭제한 장식이나 외부 장면 안의 참조는 장면 모음 백업에서 복구해야 할 수 있습니다.

## 운용

- 설정에서 ME1에 카메라 장면을 2~16개 등록합니다. ＋로 ME2~8을 추가하고 ME1에서 가져오기를 선택합니다. 후보가 여러 개면 원하는 소스를 선택하세요. 직접 지정 시 이름과 한글 초성으로 검색할 수 있습니다.
- 기준 장면의 해당 항목에서 회전, 좌우·상하 반전과 자르기를 동기화합니다. 동일 소스가 여러 번 나오면 번호를 지정하세요. 위치와 크기 및 추가 항목은 ME별로 관리합니다. 원본을 선택하면 동기화를 중지합니다. 같은 장면의 그룹은 탐색하며 중첩 장면은 직접 기준 장면으로 선택하세요.
- 행 번호를 끌거나 화살표로 순서를 바꿉니다. 우측 이름은 버튼 별칭입니다. ME 복제는 입력 구성만 복사합니다. 프리셋은 같은 장면 모음의 UUID 기준으로 ME 입력 및 배치를 연결합니다. 영상 및 장면 데이터는 별도로 보관하세요.
- 시작 카메라 기본값은 CAM 2입니다. 적용은 현재 입력을 따라갑니다. 송출 중인 소스를 목록에서 제외하면 카메라 전환 후 교체합니다. 대기 중 재시작하면 새 설정의 시작 입력을 사용합니다. MIX 도중에는 전환 완료 후 적용하세요.
- ME 연동은 동일 번호의 카메라를 함께 전환합니다. 방송 잠금은 설정 창을 잠그며 카메라 전환은 유지합니다. 출력 소스 ID camera_mix_hybrid_output, camera_mix_hybrid.* 단축키와 obs_link_state_v1을 유지합니다.
- 기본 제어는 C++ 및 Qt에서 동작하며 Lua 등록이 필요 없습니다. 시험한 OBS 버전은 33.0.3입니다. 실장비의 PGM/PVW, 음성, 멀티뷰, 탈리 상태는 방송 전 확인하세요.

## 개발

Stream Deck 변경 시 streamdeck/build.ps1을 먼저 실행합니다. scripts/build-obs33.ps1 -ObsPath <OBS33경로> -ObsSourceDir <OBS33소스경로> -QtPath <Qt6경로> 후 scripts/package-controller.ps1을 실행합니다. 버전은 native/camera-mix-hybrid/CMakeLists.txt에서 관리합니다. SJ_QA 옵션은 격리된 테스트 전용입니다. 일반 빌드에서는 끕니다.



