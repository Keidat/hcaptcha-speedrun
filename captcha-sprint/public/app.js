(() => {
  'use strict';
  const $ = id => document.getElementById(id), cfg = window.CAPTCHA_CONFIG || {};
  const recordKey = 'captcha-sprint.records.v1';
  let game=null, widget=null, mode='idle', busy=false, elapsed=0, anchor=0, running=false;
  let records=[], best=null;
  try { const value=JSON.parse(localStorage.getItem(recordKey+'.best')||'null'); if(Number.isFinite(value)&&value>=0)best=value; } catch {}
  const format = ms => { const cs=Math.floor(Math.max(0,ms)/10); return `${String(Math.floor(cs/6000)).padStart(2,'0')}:${String(Math.floor(cs/100)%60).padStart(2,'0')}.${String(cs%100).padStart(2,'0')}`; };
  try { const value=JSON.parse(localStorage.getItem(recordKey)||'[]'); if(Array.isArray(value)) records=value.filter(x=>Number.isFinite(x.ms)&&x.ms>=0&&typeof x.date==='string').slice(0,10); } catch {}
  function showRecords(){ $('best').textContent=best!==null?format(best):'—'; $('history').replaceChildren(...records.slice(0,5).map(x=>{const li=document.createElement('li');li.textContent=`${format(x.ms)} · ${x.date}`;return li;})); }
  showRecords();
  $('clear').onclick=()=>{records=[];best=null;try{localStorage.removeItem(recordKey);localStorage.removeItem(recordKey+'.best');}catch{}showRecords();};
  for(let i=0;i<10;i++) $('track').append(document.createElement('span'));
  function message(text){$('status').textContent=text;}
  function button(text,disabled=false){$('action').textContent=text;$('action').disabled=disabled;}
  function tick(){if(running)$('timer').textContent=format(elapsed+performance.now()-anchor);requestAnimationFrame(tick);} requestAnimationFrame(tick);
  const errors={cooldown:'잠시 기다린 후 다시 눌러 주세요.',session_expired:'도전 시간이 만료되었습니다. 새 도전을 시작해 주세요.',server_not_configured:'서버의 사이트키와 시크릿 설정이 필요합니다.',verification_failed:'인증이 거절되었거나 만료되었습니다. 새 인증으로 재시도해 주세요.',verification_unavailable:'검증 서비스에 연결하지 못했습니다. 잠시 후 새 인증으로 재시도해 주세요.',hostname_mismatch:'사이트 도메인 설정을 확인해 주세요.',token_reused:'이미 제출한 인증입니다. 새 인증으로 재시도해 주세요.',origin_denied:'허용된 사이트 주소가 아닙니다. 서버 CORS 설정을 확인해 주세요.'};
  async function api(path,body){const response=await fetch(cfg.apiBase.replace(/\/$/,'')+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000),credentials:'omit'});let data;try{data=await response.json();}catch{throw new Error('서버 응답을 읽지 못했습니다.');}if(!response.ok){const error=new Error(errors[data.error]||'요청을 처리하지 못했습니다. 잠시 후 재시도해 주세요.');error.code=data.error;throw error;}return data;}
  function apply(data){game=data;elapsed=data.elapsedMs;anchor=performance.now();$('round').textContent=`${String(data.round).padStart(2,'0')} / 10`;[...$('track').children].forEach((el,i)=>el.classList.toggle('done',i<data.round));if(data.complete)finish();}
  function hideWidget(){ $('captcha').hidden=true; }
  function finish(){running=false;mode='finished';hideWidget();$('timer').textContent=format(game.elapsedMs);$('phase').textContent='RUN COMPLETE';$('result').hidden=false;$('result-copy').textContent=`10회 서버 검증 완료 · ${format(game.elapsedMs)}`;$('stop').hidden=true;button('다시 도전하기');message('기록은 개인 비교용입니다. 문제와 네트워크 조건은 매번 달라집니다.');best=best===null?game.elapsedMs:Math.min(best,game.elapsedMs);records.unshift({ms:game.elapsedMs,date:new Date().toLocaleDateString('ko-KR')});records=records.slice(0,10);try{localStorage.setItem(recordKey,JSON.stringify(records));localStorage.setItem(recordKey+'.best',JSON.stringify(best));}catch{message('인증 완료! 브라우저 저장 공간을 사용할 수 없어 기록은 저장되지 않았습니다.');}showRecords();}
  function recover(text){if(!game||game.complete)return;hideWidget();mode='retry';message(text);button('상태 확인 후 새 인증');}
  function renderRound(){
    $('idle').hidden=true;$('captcha').hidden=false;
    if(widget!==null){hcaptcha.reset(widget);mode='solving';button('인증을 완료해 주세요',true);$('phase').textContent=`ROUND ${game.round+1} / VERIFY`;message('아래 공식 위젯에서 직접 인증해 주세요.');return;}
    mode='solving';button('인증을 완료해 주세요',true);$('phase').textContent=`ROUND ${game.round+1} / VERIFY`;
    message('아래 공식 위젯에서 직접 인증해 주세요.');
    // Reset only after a user click; never execute or force a challenge.
    widget=hcaptcha.render('captcha',{sitekey:cfg.sitekey,theme:'dark',size:matchMedia('(max-width: 380px)').matches?'compact':'normal',callback:verify,'expired-callback':()=>{if(mode==='solving')recover('인증이 만료되었습니다. 새 인증으로 재시도해 주세요.');},'chalexpired-callback':()=>{if(mode==='solving')recover('문제 시간이 만료되었습니다. 잠시 후 재시도해 주세요.');},'error-callback':()=>{if(mode==='solving')recover('인증을 불러오지 못했거나 서비스가 제한했습니다. 잠시 후 재시도하고, 반복되면 중단해 주세요.');}});
  }
  async function verify(token){
    if(busy||mode!=='solving'||!game)return;
    busy=true;mode='verifying';button('서버 확인 중…',true);$('stop').disabled=true;message('서버에서 인증을 검증하고 있습니다.');
    try{const data=await api('/verify',{id:game.id,round:game.round+1,token});apply(data);if(!data.complete){hideWidget();mode='next';message(`${data.round}라운드 검증 완료. 준비되면 다음 라운드를 시작하세요.`);button('다음 라운드');}}
    catch(error){recover(error.message);}
    finally{busy=false;$('stop').disabled=false;}
  }
  $('action').onclick=async()=>{
    if(busy)return;busy=true;$('stop').disabled=true;button('준비 중…',true);
    try{
      if(mode==='idle'||mode==='finished'){
        apply(await api('/start',{}));running=true;$('result').hidden=true;$('stop').hidden=false;renderRound();
      } else {
        // Reconcile uncertain network results BEFORE creating another token.
        const oldRound=game.round;apply(await api('/status',{id:game.id}));
        if(!game.complete){if(mode==='retry'&&game.round>oldRound){mode='next';message('서버에 저장된 성공 기록을 복구했습니다.');button('다음 라운드');}else renderRound();}
      }
    }catch(error){message(error.message);if(error.code==='session_expired'){running=false;game=null;mode='idle';hideWidget();$('stop').hidden=true;button('새 도전 시작');}else button(game&&!game.complete?'상태 확인 후 재시도':'다시 시작');}
    finally{busy=false;$('stop').disabled=false;}
  };
  $('stop').onclick=()=>{if(busy)return;running=false;game=null;mode='idle';if(widget!==null)hcaptcha.reset(widget);hideWidget();$('idle').hidden=false;$('stop').hidden=true;$('phase').textContent='RUN ENDED';message('도전을 끝냈습니다. 미완료 기록은 저장하지 않습니다.');button('새 도전 시작');};
  const configured=typeof cfg.sitekey==='string'&&!cfg.sitekey.includes('REPLACE')&&cfg.sitekey!=='10000000-ffff-ffff-ffff-000000000001'&&/^https?:\/\//.test(cfg.apiBase||'')&&!cfg.apiBase.includes('YOUR_');
  if(!configured){message('연결 설정이 필요합니다. README에 따라 public/config.js의 사이트키와 API 주소를 입력해 주세요.');button('hCaptcha 연결 대기 중',true);return;}
  window.onHCaptchaReady=()=>{message('준비 완료. 시작 시 서버에서 시간을 측정합니다.');button('10라운드 시작');};
  const script=document.createElement('script');script.src='https://js.hcaptcha.com/1/api.js?onload=onHCaptchaReady&render=explicit&hl=ko';script.async=true;script.defer=true;script.onerror=()=>message('hCaptcha를 불러오지 못했습니다. 네트워크나 차단 확장 프로그램을 확인하고 새로고침해 주세요.');document.head.append(script);
})();


