/* 雲端存檔同步測試：在儲存庫根目錄執行 node --test tests/cloud-sync.test.js
 * 不需要安裝任何套件，也不會連到真正的 Supabase。每個 Device 是一台模擬的裝置（自己的 localStorage），
 * 載入遊戲真正的 02-save、16-backup、17-cloud、28-picker；雲端用 Cloud 模擬（規則和 lt_save／lt_load 相同）。
 * 時間加快 100 倍（遊戲裡的 4 秒＝測試的 40 毫秒）。 */
const {test}=require('node:test'); const assert=require('node:assert'); const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const JS=process.env.GAME_JS||path.join(__dirname,'..','js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const copy=x=>JSON.parse(JSON.stringify(x));

class Cloud{
  constructor(save){ this.rev=1; this.save=save; this.token='tok'; }
  call(fn,a){
    if(fn==='lt_login') return {token:this.token,rev:this.rev,save:this.save,username:'amy'};
    if(a.p_token!==this.token) return {http:400,message:'bad_session'};
    if(fn==='lt_load') return {rev:this.rev,save:this.save,username:'amy'};
    if(a.p_rev!==null&&a.p_rev!==this.rev) return {conflict:true,rev:this.rev,save:this.save};
    this.save=copy(a.p_save); return {rev:++this.rev};
  }
}
class Device{
  constructor(cloud,store){ this.cloud=cloud; this.store=store||new Map(); this.online=true; this.loseReply=false; this.delay=0; this.reloads=0; this.open(); }
  open(){
    this.timers=[]; const self=this, els={};
    const el=()=>({hidden:true,value:'',textContent:'',innerHTML:'',className:'',classList:{add(){},remove(){},toggle(){}},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},focus(){},click(){}});
    const $=id=>els[id]||(els[id]=el()); this.$=$;
    const T=f=>(fn,ms)=>{ const t=f(fn,(ms||0)/100); self.timers.push(t); return t; };
    const g={console,$,els,TextEncoder,TextDecoder,Blob,Response,btoa,atob,performance,veil:$('veil'),canvas:el(),
      localStorage:{getItem:k=>self.store.has(k)?self.store.get(k):null,setItem:(k,v)=>self.store.set(k,String(v)),removeItem:k=>self.store.delete(k)},
      sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
      document:{addEventListener(){},hidden:false,createElement:el,body:el()},location:{reload(){ self.reloads++; self.close(); setTimeout(()=>self.open(),0); }},addEventListener(){},
      setTimeout:T(setTimeout),setInterval:T(setInterval),clearTimeout,clearInterval,
      fetch:async(u,o)=>{ if(!self.online) throw new Error('net'); const r=self.cloud.call(u.split('/').pop(),JSON.parse(o.body)); const text=JSON.stringify(r); await wait(self.delay);
        if(self.loseReply) throw new Error('net'); return {ok:!r.http,text:async()=>text}; }};
    this.c=vm.createContext(g);
    this.run(`var mode='pick',talk=null,pet=null,isTouch=false,player={ch:null,yaw:0,pos:{set(){}}},cam={},CAPES=[],CLASSES={},LEVELS={},SUB={math:{name:'數學'}},SUBJ_DATA={},toasts=[],achOnEnter=false;
      const nop=()=>{}; var heroFromLook=()=>({}),grantHero=nop,migratePets=nop,applyLevel=nop,rebuildPlayer=nop,rebuildPet=nop,hud=nop,stopMove=nop,endTalk=nop,startTour=nop,sfx=nop,openCreator=nop;
      var checkAch=()=>{ if(achOnEnter){ achOnEnter=false; save.ach.x=1; persist(); } };
      var weekState=()=>({sub:'math'}),toast=t=>toasts.push(t),esc=String,panelShell=(a,b,c)=>a+c;
      var openPanel=h=>{ veil.innerHTML=h; veil.hidden=false; mode='ui'; }, closePanel=()=>{ if(acctLock) return; veil.hidden=true; veil.innerHTML=''; mode='play'; };`);
    for(const f of ['02-save.js','16-backup.js','17-cloud.js','28-picker.js']) vm.runInContext(fs.readFileSync(path.join(JS,f),'utf8'),this.c,{filename:f});
    if(this.id) this.run(`pickProfile('${this.id}')`);
  }
  close(){ this.timers.forEach(t=>{clearTimeout(t);clearInterval(t);}); }
  async reopen(){ this.close(); this.open(); await wait(80); }
  run(code){ return vm.runInContext(code,this.c); }
  earn(n){ this.run(`addCoins(${n},'battle');persist()`); }
  get coins(){ return this.run('save.coins'); }
  get asking(){ return this.run(`!veil.hidden&&veil.innerHTML.includes('兩份進度不一樣')`); }
  add(save,rev,flag){ const id='p1'; this.store.set('learning-town-medieval-v1:'+id,JSON.stringify({...save,cloud:{user:'amy',rev}})); this.store.set('learning-town-profiles-v1',JSON.stringify({list:[{id}],cur:id}));
    this.store.set('learning-town-cloud:'+id,'tok'); if(flag!==undefined) this.store.set('learning-town-unsynced:'+id,flag); this.id=id; }
}
const START={name:'小美',created:true,toured:1,coins:100,look:{cls:'Knight',hero:{}},quests:{},ach:{},math:{units:{}}};
async function setup(t,n=1){ const cloud=new Cloud(copy(START)); const ds=[]; for(let i=0;i<n;i++){ const d=new Device(cloud); d.add(START,1,'0'); ds.push(d); await d.reopen(); } t.after(()=>ds.forEach(d=>d.close())); return [cloud,...ds]; }

test('一般遊玩：進度會上傳',async t=>{ const [c,a]=await setup(t); a.earn(20); await wait(100); assert.equal(c.save.coins,120); assert.equal(a.run('cloudState.dirty'),false); });
test('上傳途中又得到金幣：新進度會補傳',async t=>{ const [c,a]=await setup(t); a.delay=80; a.earn(10); a.run('cloudPush()'); await wait(20); a.earn(50); await wait(300); assert.equal(a.coins,160); assert.equal(c.save.coins,160); });
test('離線玩＋別台也玩過：重新開啟時要詢問，不能直接蓋掉',async t=>{
  const [c,a,b]=await setup(t,2); await a.reopen(); a.online=false; a.earn(500); await wait(80); b.run('pickProfile("p1")'); await wait(80); b.earn(5); await wait(100);
  a.online=true; await a.reopen(); assert.equal(a.asking,true); assert.equal(a.coins,600); assert.equal(c.save.coins,105);
  a.earn(1); await wait(100); assert.equal(c.save.coins,105,'選好之前不能上傳');
  a.$('cfLocal').onclick(); await wait(80); assert.equal(c.save.coins,601); assert.equal(a.asking,false); });
test('詢問時選雲端的：載入雲端進度',async t=>{ const [c,a]=await setup(t); a.online=false; a.earn(500); c.rev++; c.save={...c.save,coins:105,sid:'other'}; a.online=true; await a.reopen(); assert.equal(a.asking,true); a.$('cfCloud').onclick(); await wait(100); assert.equal(a.coins,105); assert.equal(a.asking,false); assert.equal(c.save.coins,105); });
test('詢問時直接關掉網頁：下次還是會問',async t=>{ const [c,a]=await setup(t); a.online=false; a.earn(500); c.rev++; c.save={...c.save,coins:105,sid:'other'}; a.online=true; await a.reopen(); await a.reopen(); assert.equal(a.asking,true); assert.equal(c.save.coins,105); });
test('離線玩、沒有別台：重新開啟後自動補傳',async t=>{ const [c,a]=await setup(t); a.online=false; a.earn(500); await a.reopen(); a.online=true; await a.reopen(); assert.equal(a.asking,false); assert.equal(c.save.coins,600); });
test('只有別台玩過：直接載入雲端，不用問',async t=>{ const [c,a]=await setup(t); c.rev++; c.save={...c.save,coins:300,sid:'other'}; await a.reopen(); await wait(60); assert.equal(a.coins,300); assert.equal(a.asking,false); assert.equal(a.reloads,1); });
test('離線時只是打開遊戲：不算新進度',async t=>{ const [c,a]=await setup(t); a.online=false; await a.reopen(); c.rev++; c.save={...c.save,coins:300,sid:'other'}; a.online=true; await a.reopen(); await wait(60); assert.equal(a.asking,false); assert.equal(a.coins,300); });
test('上傳成功但沒收到回覆：認得是自己傳的，不用問',async t=>{ const [c,a]=await setup(t); a.loseReply=true; a.earn(20); await wait(80); assert.equal(c.save.coins,120); a.earn(7); a.close(); a.loseReply=false; await a.reopen(); assert.equal(a.asking,false); assert.equal(a.coins,127); assert.equal(c.save.coins,127); });
test('戰鬥中發現兩邊不同：打完才問',async t=>{ const [c,a]=await setup(t); a.run("mode='battle'"); c.rev++; c.save={...c.save,coins:105,sid:'other'}; a.earn(30); await wait(100); assert.equal(a.asking,false); assert.equal(a.run('mode'),'battle'); a.run("mode='play'"); await wait(30); assert.equal(a.asking,true); });
test('登入過期後繼續玩：重新登入時不會遺失',async t=>{ const [c,a]=await setup(t); c.token='new'; a.earn(40); await wait(80); a.earn(1); assert.equal(a.run('cloudTok()'),null); c.rev++; c.save={...c.save,coins:105,sid:'other'};
  a.run('openLoginForCurrent()'); a.$('acU').value='amy'; a.$('acP').value='1234'; await a.$('acGo').onclick(); await wait(40); assert.equal(a.asking,true); assert.equal(a.coins,141); assert.equal(c.save.coins,105); });
test('換成別的帳號登入：選好之前不會蓋掉雲端',async t=>{ const [c,a]=await setup(t); c.token='new'; a.run("save.cloud=undefined;lsDel(TOK_KEY(curId))"); a.run('openLoginForCurrent()'); a.$('acU').value='amy'; a.$('acP').value='1234'; await a.$('acGo').onclick(); a.run("save.coins=999;persist()"); await wait(80); assert.equal(a.asking,true); await a.reopen(); assert.equal(a.asking,true); assert.equal(c.save.coins,100); });
test('選擇畫面登入同一個帳號：不會蓋掉沒上傳的進度',async t=>{ const [c,a]=await setup(t); a.online=false; a.earn(500); a.online=true; c.rev++; c.save={...c.save,coins:105,sid:'other'}; a.run("mode='pick';openLogin()"); a.$('acU').value='amy'; a.$('acP').value='1234'; await a.$('acGo').onclick(); await wait(120); assert.equal(a.coins,600); assert.equal(a.asking,true); });
test('第 33 版留下的存檔：不確定有沒有上傳過就先問',async t=>{ const [c,a]=await setup(t); a.store.delete('learning-town-unsynced:p1'); c.rev++; c.save={...c.save,coins:105}; await a.reopen(); assert.equal(a.asking,true); });
test('還原備份後：不會被雲端直接取代',async t=>{ const [c,a]=await setup(t); a.earn(20); await wait(100); a.run(`restoreOne({id:'p1',save:{...${JSON.stringify(START)},coins:77,cloud:{user:'amy',rev:1}}},false)`); await a.reopen(); assert.equal(a.asking,true); assert.equal(a.coins,77); });
