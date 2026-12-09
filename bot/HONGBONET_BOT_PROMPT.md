# TEND 봇에 홍보넷 기능을 추가하는 작업 지시문

기존 TEND 봇 프로젝트에 홍보넷 연동 기능을 추가한다. **기존 기능을 갈아엎거나 기존 파일을 통째로 재작성하지 말고**, 현재 프로젝트 구조와 DB 접근 방식을 먼저 확인한 뒤 최소 변경으로 구현한다.

## 프로젝트 기준

- 봇 프로젝트: 기존 TEND 봇 저장소
- 진입점: `TEND/main.py`
- DB 접근 코드: `TEND/database.py`
- 설정: `TEND/config.py`
- 명령어 모듈: `TEND/cogs/`
- 홍보넷 웹: `https://woobinfire0222-maker.github.io/hongbonet/`
- Supabase project ref: `jdzkfwstfdhumxaahltu`
- 이미 TEND/MODU가 사용하는 Supabase 연결과 환경 변수를 재사용한다. Service Role Key를 소스 코드에 하드코딩하거나 Git에 커밋하지 않는다.

## 핵심 목표

홍보넷에 등록되어 검토 승인을 받은 Discord 서버들이 서로의 커뮤니티를 소개할 수 있게 한다. 단, **서버 관리자가 참여를 명시적으로 켜고 홍보 채널을 직접 지정한 서버에만** 홍보 메시지를 게시한다.

- 사용자 개인 DM 발송 금지
- 참여하지 않은 서버에 홍보 메시지 게시 금지
- 서버당 기본 게시 간격 12시간
- 서버 관리자는 언제든 참여를 중지할 수 있음
- 자기 서버를 자기 서버에 홍보하지 않음
- 같은 출처 서버가 같은 대상 서버에 반복 노출되지 않도록 최근 7일 발송 이력 확인
- 초대 링크와 등록 상태가 유효한 승인 서버만 홍보 대상으로 선택
- 홍보 메시지는 한 번에 하나씩, 일반 채팅을 도배하지 않도록 설정된 채널에서만 게시

## 새 Cog

새 파일 `TEND/cogs/hongbonet.py`를 추가한다. 프로젝트의 기존 Cog 등록 방식, Discord.py 버전, 로깅, Supabase 클라이언트 사용법을 먼저 확인하고 그 패턴을 따른다.

### 슬래시 명령어

명령어 그룹: `/홍보넷`

1. `/홍보넷 참여 채널:<텍스트 채널>`
   - `manage_guild` 권한 필요.
   - 현재 Discord 서버가 `hongbonet_servers`에 등록되어 있고 `status='approved'`, `is_public=true`인지 확인한다.
   - 지정 채널이 현재 서버에 속하는지 확인한다.
   - 봇에게 해당 채널의 View Channel, Send Messages, Embed Links 권한이 있는지 확인한다.
   - 확인이 끝나면 `hongbonet_promo_settings`를 upsert한다.
   - 필드: `server_id`, `enabled=true`, `channel_id`, `cooldown_hours=12`, `updated_at=now()`.
   - 성공/실패 결과는 ephemeral 응답으로 안내한다.

2. `/홍보넷 중지`
   - `manage_guild` 권한 필요.
   - 현재 서버의 `hongbonet_promo_settings.enabled=false`로 변경한다.
   - 즉시 중단되며 이미 게시된 메시지를 임의로 삭제하지 않는다.

3. `/홍보넷 상태`
   - 현재 서버의 등록 여부, 공개 상태, 참여 여부, 대상 채널, 다음 게시 가능 시점을 보여준다.
   - 미등록 서버에는 웹에서 직접 등록하도록 안내한다.

4. `/홍보넷 끌어올리기`
   - `manage_guild` 권한 필요.
   - 승인 및 공개 상태인 현재 서버의 `last_bump_at`, `bump_count`를 갱신한다.
   - 6시간 쿨다운을 검사한다.
   - 웹의 끌어올리기와 동일한 쿨다운을 공유한다. 동시 요청으로 중복 처리되지 않도록 DB transaction 또는 원자적 RPC를 사용한다.
   - 성공하면 웹 목록에서 최근 끌어올린 서버로 정렬될 수 있게 한다.

## 자동 홍보 스케줄러

Cog의 load/unload 생명주기에 맞춰 `discord.ext.tasks.loop`를 사용한다. 기존 봇 스케줄러가 있으면 새 loop를 추가하기 전에 공용 스케줄러 구조를 우선 확인한다.

30분마다 다음 순서로 처리한다.

1. `hongbonet_promo_settings`에서 `enabled=true`인 대상 서버를 조회한다.
2. 연결된 `hongbonet_servers` 행이 `status='approved'` 및 `is_public=true`인지 확인한다.
3. `last_sent_at`과 `cooldown_hours`로 게시 가능 여부를 확인한다.
4. 봇이 실제로 해당 Discord 서버에 들어가 있는지 확인한다.
5. 지정 채널이 현재 서버에 존재하며 봇이 메시지를 보낼 수 있는지 확인한다.
6. 대상 서버 자신의 등록 정보는 후보에서 제외한다.
7. 출처 후보는 `hongbonet_servers.status='approved'`, `is_public=true`, 유효한 `invite_url`인 행으로 제한한다.
8. 동일한 출처-대상 조합이 최근 7일 이내 `hongbonet_promo_logs`에 있으면 제외한다.
9. 한 출처 서버가 짧은 시간에 지나치게 반복 노출되지 않도록 최근 발송량도 확인한다.
10. 후보가 없으면 아무 메시지도 보내지 않고 다음 주기에 다시 확인한다.
11. 후보 중 하나를 선택해 대상 서버의 설정된 채널에 Embed 하나를 게시한다.
12. 게시 성공 후 `hongbonet_promo_logs`에 출처/대상/채널/메시지 ID/status/sent_at을 기록하고, 대상의 `last_sent_at`을 갱신한다.
13. Discord API 오류가 나면 오류를 로그에 기록하고 다른 서버나 다른 채널로 우회 게시하지 않는다.

### 홍보 Embed 구성

- 제목: 출처 서버 이름
- 본문: 한 줄 소개
- 카테고리와 태그
- Discord 초대 링크 버튼 또는 링크
- 홍보넷 서버 상세 페이지: `https://woobinfire0222-maker.github.io/hongbonet/?server=<서버 UUID>`
- 광고/홍보임을 숨기지 않고 홍보넷을 통해 전달된 서버 소개임을 표시한다.
- 서버가 제공한 설명을 그대로 렌더링하되 멘션/대량 ping은 절대 사용하지 않는다. `allowed_mentions=discord.AllowedMentions.none()`을 적용한다.

## 서버 상태 동기화

기존 on_ready / on_guild_join / on_guild_remove 이벤트 흐름에 최소한으로 연결한다.

- 봇이 들어 있는 등록 서버: `hongbonet_servers.bot_in_server=true`, `member_count=guild.member_count`
- 봇이 나간 서버: `bot_in_server=false`
- 등록 전 서버나 미승인 서버에 대해 임의로 등록 행을 생성하지 않는다.
- 기존 TEND 길드 동기화 로직과 충돌하지 않게 별도 함수로 분리한다.

## DB 테이블

웹 프로젝트에서 생성한 아래 테이블을 사용한다. 기존 TEND/MODU 테이블을 수정하거나 이름을 바꾸지 않는다.

### `hongbonet_servers`
- `id` UUID
- `discord_guild_id` Discord 서버 ID 문자열
- `guild_name`, `guild_icon`
- `short_description`, `description`, `invite_url`, `banner_url`
- `category`, `tags`
- `member_count`, `bot_in_server`
- `status`, `is_public`
- `bump_count`, `last_bump_at`

### `hongbonet_promo_settings`
- `server_id` 등록 서버 UUID
- `enabled` 참여 여부
- `channel_id` 관리자가 직접 선택한 홍보 채널
- `cooldown_hours` 6~48시간
- `last_sent_at`

### `hongbonet_promo_logs`
- `source_server_id`, `destination_server_id`
- `destination_guild_id`, `channel_id`, `message_id`
- `status`, `error_message`, `sent_at`

봇은 기존 TEND에서 사용하는 Supabase Service Role 연결을 통해 이 테이블을 읽고 쓴다. 키는 환경 변수 또는 기존 비밀 설정에서만 읽는다. 새 키를 코드에 작성하지 않는다.

## 오류 및 안전 처리

- 봇이 채널에 접근할 수 없으면 게시하지 말고 로그에 남긴다.
- 서버가 홍보넷에서 삭제/반려/비공개 처리되면 자동 홍보 대상에서 제외한다.
- 서버 관리자가 참여를 중지하면 다음 스케줄부터 즉시 제외한다.
- 서버 초대 링크가 만료되거나 유효하지 않으면 홍보 후보에서 제외한다.
- 메시지 본문에서 @everyone, @here, 역할/사용자 멘션이 실행되지 않도록 한다.
- 서버 관리자의 명시적 설정 없이 채널을 자동 선택하거나 DM을 보내지 않는다.
- 데이터베이스 오류가 나도 기존 TEND 명령어 및 봇 시작을 중단시키지 않는다.
- 봇 토큰, Supabase Service Role Key, Discord OAuth Token을 로그에 남기지 않는다.

## 완료 조건

- 기존 TEND 봇 기능과 명령어가 그대로 작동한다.
- `/홍보넷 참여`, `/홍보넷 중지`, `/홍보넷 상태`, `/홍보넷 끌어올리기`가 등록된다.
- 참여하지 않은 서버에는 메시지가 게시되지 않는다.
- 참여 서버의 지정 채널에만 홍보 메시지가 게시된다.
- 12시간 기본 쿨다운 및 7일 중복 방지가 작동한다.
- 봇이 재시작되어도 참여 설정과 발송 이력이 유지된다.
- 실제 Discord 채널 전송은 테스트 서버에서 검증하고, 운영 서버에 임의 테스트 메시지를 보내지 않는다.
- 변경 파일 목록과 테스트 결과를 마지막에 보고한다.
