# 홍보넷 · HONGBONET

디스코드 서버를 직접 등록하고, 관심사에 맞는 커뮤니티를 발견하는 서버 디렉터리입니다.

## 현재 구현

- Discord OAuth 로그인
- Discord OAuth `guilds` scope로 로그인한 사용자의 서버 목록 조회
- 서버 소유자 또는 관리자 권한 확인 후 직접 등록
- 등록 정보는 `pending` 상태로 저장되고 운영진 검토 후 공개
- 공개 서버 검색, 카테고리 필터, 태그 검색, 상세 정보, 초대 링크
- 내 서버 관리: 소개 수정, 공개/비공개 전환, 검토 상태 확인, 대기 중인 등록 삭제
- 6시간 간격의 서버 끌어올리기
- 관리자 검토 화면
- 홍보넷 광고 약관 및 Discord OAuth 기반 광고 수신 동의·철회 페이지\n- 광고 수신 상태와 동의·철회 이력 저장 및 RLS 보호\n- 홍보넷 봇의 선택형 서버 간 채널 홍보를 위한 DB 테이블

## 배포

GitHub Pages 배포 워크플로가 포함되어 있습니다.

1. 저장소 Settings → Pages → Build and deployment에서 Source를 **GitHub Actions**로 설정합니다.
2. 같은 화면의 Custom domain에 `hongbonet.tendsite.shop`을 입력하고 Save를 누릅니다.
3. 도메인 DNS 관리에서 아래 CNAME을 설정합니다.
   - 유형: `CNAME`
   - 이름: `hongbonet`
   - 대상: `woobinfire0222-maker.github.io`
4. 저장소 Actions에서 `Deploy Hongbonet to GitHub Pages`가 성공하는지 확인합니다. 이후 `main` 브랜치 push마다 자동 배포됩니다.
5. 접속 주소: [https://hongbonet.tendsite.shop](https://hongbonet.tendsite.shop)

GitHub Pages 설정과 DNS 레코드는 현재 연결된 GitHub 권한으로 변경할 수 없어 저장소 소유자가 한 번 직접 설정해야 합니다. 기존 TEND·MODU DNS 레코드는 변경하지 않습니다.

## Supabase / Discord 인증 설정

TEND와 MODU가 함께 사용하는 Supabase 프로젝트를 사용합니다. 기존 TEND/MODU 테이블과 Edge Function은 수정하지 않고 `hongbonet_` 접두사 테이블만 추가했습니다.

- Supabase 프로젝트: `jdzkfwstfdhumxaahltu`
- Discord 로그인은 Supabase Auth의 Discord Provider를 사용합니다.
- OAuth 요청 scope: `identify guilds`
- Supabase Authentication → URL Configuration → Redirect URLs에 아래 주소를 **추가**합니다.

```
https://hongbonet.tendsite.shop/**
```

TEND/MODU가 사용하는 기존 Site URL은 변경하지 마세요. 서비스별 `redirectTo`를 사용합니다. Discord Developer Portal의 기존 Supabase callback URL도 그대로 둡니다.

## 관리자 계정 등록

관리자 권한은 Discord 프로필 이름이나 사용자가 수정할 수 있는 metadata로 판정하지 않습니다. Supabase Auth의 실제 사용자 UUID를 `hongbonet_admins` 테이블에 등록해야 합니다.

1. 홍보넷에 Discord로 로그인합니다.
2. 내 서버 관리 영역의 **계정 ID 복사**를 누릅니다.
3. Supabase SQL Editor에서 아래 SQL의 UUID를 본인 값으로 바꿔 실행합니다.

```sql
insert into public.hongbonet_admins (user_id)
values ('여기에_복사한_계정_UUID')
on conflict (user_id) do nothing;
```

이후 새로고침하면 등록 검토 화면이 표시됩니다. 관리자 등록은 한 번만 하면 됩니다.

## 서버 등록 검증

브라우저에서 서버 ID만 조작해 등록할 수 없도록 등록 요청은 `hongbonet-register` Edge Function에서 처리합니다.

- Supabase JWT를 검증합니다.
- Discord Provider Token으로 Discord API의 사용자 서버 목록을 조회합니다.
- 해당 계정이 서버 소유자이거나 `ADMINISTRATOR` 권한을 보유했는지 확인합니다.
- 서버 이름과 아이콘은 Discord API 응답에서 가져옵니다.
- 검증된 요청만 `pending`으로 등록합니다.

Edge Function은 `verify_jwt = true`로 배포되어 있습니다. Service Role Key는 함수 환경에서만 사용하며 저장소에 넣지 않습니다.

## 데이터베이스

마이그레이션은 `supabase/migrations/`에 있습니다. 실제 Supabase 프로젝트에도 아래 전용 테이블이 적용되어 있습니다.

- `hongbonet_servers`
- `hongbonet_admins`
- `hongbonet_promo_settings`
- `hongbonet_promo_logs`

RLS가 활성화되어 있으며, 공개 서버만 비로그인 사용자에게 표시됩니다. 등록자 본인은 자신의 등록 정보만 관리할 수 있고, 검토 상태나 Discord 서버 ID 등 보호 필드는 직접 변경할 수 없습니다.

## 봇 연동

봇 구현용 지시문은 [bot/HONGBONET_BOT_PROMPT.md](bot/HONGBONET_BOT_PROMPT.md)에 있습니다.

서버 간 홍보는 관리자가 홍보 채널을 직접 지정하고 참여를 켠 서버에만 게시하도록 설계했습니다. DM 자동 발송이나 참여하지 않은 서버에 대한 자동 홍보는 하지 않습니다.

## 운영 기준

- 서버 등록은 서버 소유자 또는 관리자 권한이 있는 계정만 가능합니다.
- 등록 정보는 검토 전까지 공개되지 않습니다.
- 허위 소개, 사칭, 피싱, 사기, 불법 콘텐츠, 성인물, 도박, 약물 및 악성 링크를 홍보하는 서버는 공개하지 않습니다.
- 서버 참여와 서버 내부 활동은 이용자가 각 서버의 규칙을 확인하고 결정합니다.
- 홍보넷은 Discord와 제휴하거나 공식 운영하는 서비스가 아닙니다.
