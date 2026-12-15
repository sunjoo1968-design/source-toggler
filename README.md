# SJ-Controller

SunjooAn · v0.5.0 · OBS 33 전용 · Windows x64

입력 UUID를 기준으로 변경된 이름을 복구하며 전환 중 중복 요청 처리를 개선했습니다. 기존 스크립트와 단축키로 조작합니다.

연동 전환 전에 ME1 입력 소스가 남아 있는지 확인합니다. 이전 버전의 설치 및 배포 기록은 아래에 보존합니다. 이번 버전은 ZIP 내 설치 안내를 따르세요.

---

# OBS Link Controller 0.4.1 · OBS 33 Windows x64

SunjooAn · 개발 검증판

카메라 드롭다운을 열고 상단에 검색어를 입력하세요. 클릭 또는 Enter로 선택하며 Esc로 취소합니다.

## 설치
기존 장면 모음을 내보내고 기존 DLL과 Lua를 보관하세요. 방송을 마치고 OBS를 닫은 후 설치하세요. plugins 아래 모듈 폴더를 C:/ProgramData/obs-studio/plugins/에 복사합니다. 포터블은 plugins를 OBS 루트에 합칩니다. Lua와 DLL을 함께 업데이트하고 이전 DLL을 중복 설치하지 마세요. Source Switcher 없이 ME1 장면과 ME2 이후 그룹을 전환합니다.

## 기존 ME1 이전
1. ZIP을 고정 경로에 풀고 ConvertCollection.exe에서 기존에 내보낸 장면 모음 JSON을 선택합니다. 원본 옆에 새 .obs-link.json이 생성됩니다. 기존 결과 파일은 덮어쓰지 않습니다.
2. OBS에서 새 파일을 가져옵니다. Lua는 변환 도구 옆 scripts 경로로 등록됩니다. 도구 → 스크립트에 같은 파일을 중복 등록하지 마세요. 첫 확인 시 전체 적용을 누르면 카메라 1로 전환됩니다.
3. PGM/PVW, 단축키, 소리와 배치를 확인합니다. 다른 Source Switcher 입력이나 이전 장면 모음이 필요하다면 기존 플러그인을 유지합니다. 복귀할 때는 원래 DLL, Lua, 장면 모음을 함께 복원하세요.
4. 새 구성은 도구 → 스크립트에 scripts/camera-mix-hybrid.lua를 추가하고 ME별로 장면·소스를 검색해 선택한 뒤 전체 적용합니다.

OBS Link Multiview 0.7.1 및 OBS Link Tally 1.8.0-obs.1은 obs_link_state_v1으로 출력별 활성 입력을 조회합니다. 반환된 a와 b는 각각 호출자가 해제합니다. 일반 장면과 구버전은 기존 활성 소스 탐색을 사용합니다.
