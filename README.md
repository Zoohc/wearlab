# WearLab

근육 보조 웨어러블 장치를 가상으로 만들어 시험하는 3D 물리 시뮬레이터입니다. 브라우저에서 바로 실행됩니다.

**열기: https://zoohc.github.io/wearlab/**

- 사람·개·개구리 다리·식물 모델에 센서, 구동기, 전극을 달고 핀끼리 배선한 뒤 아두이노식 코드를 올리면 회로와 근골격 동역학이 1 kHz 로 함께 계산됩니다.
- 모델 탭에서 링크·이음·스프링·케이블·지지대로 장치의 뼈대를 직접 만들어 몸에 붙이고, 공·원통·상자로 쥐기 실험을 합니다.
- 몸 옆 바닥의 조립대(평지)에서 장치를 다 만들어 구동해 본 뒤 통째로 몸의 한 자리에 붙이거나, 붙어 있는 장치를 다시 조립대로 내려 고칠 수 있습니다.
- 튜토리얼 세 개: 근전도 팔꿈치 보조, 발가락으로 움직이는 여섯 번째 손가락, 배낭 무게를 골반으로 넘기는 척추 옆 지지대.
- 서버 연산 없이 기기 안에서만 돕니다(정적 파일). 한 번 열면 오프라인에서도 열립니다.

## 구조

| 경로 | 내용 |
| --- | --- |
| `/` | 배포본(`index.html`, `app.js`, `app.css`, `assets/`) |
| `src/app` | 원본(ES 모듈, CSS) |
| `src/tools` | 인체·동물 메시를 굽는 스크립트 |
| `src/test` | 수치 시험과 브라우저 시험 |

빌드: `cd src && npm i && node build.mjs` → `src/dist/`

## 출처

- 인체 메시: MakeHuman 기본 메시·골격·가중치(CC0)를 물리 골격에 맞춰 변형.
- 3D 엔진: three.js r170 (MIT).
- 여섯 번째 손가락의 구성: Dani Clode 의 [Third Thumb](https://www.cam.ac.uk/stories/third-thumb). 척추 옆 지지대의 착안: [Second Spine](https://researchwith.stevens.edu/en/publications/second-spine-a-device-to-relieve-stresses-on-the-upper-body-durin/) 연구.
