/* PIPORA FX — ICT-inspired scalping mentor
   4H / 1H = context · 15M = setup · 5M = entry confirmation.
   Uses completed candles only. Educational decision support, not execution. */
(() => {
  "use strict";
  const FRAMES = [
    ["4h","4H","context"],
    ["1h","1H","context"],
    ["15min","15M","setup"],
    ["5min","5M","entry"]
  ];
  const state = { running:false, lastMarket:null };
  const $ = id => document.getElementById(id);
  const fmt = (value, digits) => Number.isFinite(value)
    ? value.toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits}) : "—";
  const digitsFor = market => market === "XAUUSD" ? 2 : market.endsWith("JPY") ? 3 : 5;
  function addStyles(){
    if($("piporaMentorStyles")) return;
    const style=document.createElement("style");style.id="piporaMentorStyles";
    style.textContent=`
      .mentor-panel{margin:18px 0 24px;padding:18px;background:linear-gradient(145deg,#111b19,#101722);border:1px solid #31523f;border-radius:14px}
      .mentor-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
      .mentor-kicker{color:#35d6a0;font-size:10px;font-weight:800;letter-spacing:1.2px}
      .mentor-panel h2{font-size:19px;margin:7px 0}
      .mentor-sub{color:#9ba8b8;font-size:12px;line-height:1.6}
      .mentor-scan{padding:10px 14px;border:1px solid #35d6a0;border-radius:8px;background:#35d6a0;color:#07130e;font-weight:800}
      .mentor-scan:disabled{opacity:.55}
      .mentor-frames{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:16px 0}
      .mentor-frame{padding:13px;background:#0a1017;border:1px solid #27323f;border-radius:9px;min-width:0}
      .mentor-frame small,.mentor-frame span{display:block;color:#8e9aaa;font-size:10px}
      .mentor-frame strong{display:block;font-size:16px;margin:8px 0;overflow-wrap:anywhere}
      .mentor-frame em{font-style:normal;color:#9ba8b8;font-size:10px}
      .mentor-control{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 12px}
      .mentor-control-card{padding:14px;background:#0a1017;border:1px solid #27323f;border-radius:10px}
      .mentor-control-card small{display:block;color:#9ba8b8;font-size:10px;letter-spacing:1px}
      .mentor-control-card strong{display:block;font-size:17px;margin:7px 0}
      .mentor-control-card p{font-size:11px;line-height:1.55;color:#b5c0cc;margin:0}
      .mentor-control-card[data-side="buy"]{border-color:#258866}
      .mentor-control-card[data-side="sell"]{border-color:#a34352}
      .mentor-verdict{padding:15px;background:#0a1017;border:1px solid #27323f;border-radius:10px}
      .mentor-verdict[data-tone="buy"]{border-color:#258866}
      .mentor-verdict[data-tone="sell"]{border-color:#a34352}
      .mentor-verdict[data-tone="wait"]{border-color:#78653b}
      .mentor-verdict small{color:#9ba8b8;font-size:10px;letter-spacing:1px}
      .mentor-verdict strong{display:block;font-size:21px;margin:7px 0}
      .mentor-verdict p,.mentor-list{font-size:12px;line-height:1.7;color:#b5c0cc}
      .mentor-list{margin:10px 0 0;padding-left:18px}
      .mentor-levels{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:12px}
      .mentor-levels div{padding:11px;background:#0a1017;border:1px solid #27323f;border-radius:8px;min-width:0}
      .mentor-levels small,.mentor-levels b{display:block}
      .mentor-levels small{font-size:10px;color:#8e9aaa}
      .mentor-levels b{font-size:13px;margin-top:6px;overflow-wrap:anywhere}
      .mentor-foot{font-size:10px;color:#8995a5;line-height:1.6;margin-top:12px}
      @media(max-width:700px){.mentor-frames{grid-template-columns:repeat(2,minmax(0,1fr))}.mentor-levels{grid-template-columns:1fr}.mentor-control{grid-template-columns:1fr}}
    `;
    document.head.appendChild(style);
  }
  function mount(){
    const marketPage=$("market"), chart=marketPage?.querySelector(".chart-section");
    if(!chart||$("piporaScalpingMentor"))return;
    addStyles();
    const panel=document.createElement("section");panel.id="piporaScalpingMentor";panel.className="mentor-panel";
    panel.innerHTML=`
      <div class="mentor-top"><div><span class="mentor-kicker">PIPORA FX · ICT-INSPIRED SCALPING MENTOR</span><h2>Top-down setup → 5M entry</h2><p class="mentor-sub">4H and 1H give context · 15M frames the setup · 5M must confirm the entry.</p></div><button id="mentorRun" class="mentor-scan" type="button">Scan this market</button></div>
      <div class="mentor-frames">
        <div class="mentor-frame"><small>4H · BIG PICTURE</small><strong id="mentor4h">WAITING</strong><span id="mentor4hNote">Market context</span></div>
        <div class="mentor-frame"><small>1H · STRUCTURE</small><strong id="mentor1h">WAITING</strong><span id="mentor1hNote">Intraday context</span></div>
        <div class="mentor-frame"><small>15M · SETUP</small><strong id="mentor15min">WAITING</strong><span id="mentor15minNote">Premium / discount</span></div>
        <div class="mentor-frame"><small>5M · ENTRY</small><strong id="mentor5min">WAITING</strong><span id="mentor5minNote">Sweep + MSS + FVG</span></div>
      </div>
      <div class="mentor-control">
        <div id="mentorControlCard" class="mentor-control-card" data-side="neutral"><small>5M BUYER / SELLER CONTROL</small><strong id="mentorControl">WAITING FOR DATA</strong><p id="mentorControlNote">PIPORA will measure recent candle pressure and short-term structure.</p></div>
        <div id="mentorEntryCard" class="mentor-control-card" data-side="neutral"><small>ENTRY READINESS</small><strong id="mentorEntryStatus">NOT ASSESSED</strong><p id="mentorEntryNote">Direction and entry timing are assessed separately. No chasing extended candles.</p></div>
      </div>
      <div id="mentorVerdict" class="mentor-verdict" data-tone="wait"><small>SCALPING MENTOR DECISION</small><strong id="mentorDecision">WAIT FOR DATA</strong><p id="mentorExplanation">PIPORA will inspect completed candles and explain which ICT-style conditions are present.</p><ul id="mentorReasons" class="mentor-list"><li>No setup has been assessed yet.</li></ul></div>
      <div class="mentor-levels"><div><small>Potential entry zone</small><b id="mentorEntry">—</b></div><div><small>Invalidation / stop reference</small><b id="mentorStop">—</b></div><div><small>Illustrative 2R target</small><b id="mentorTarget">—</b></div></div>
      <p id="mentorUpdated" class="mentor-foot">Uses closed provider candles only. A setup label is not an instruction to place a trade.</p>
    `;
    chart.parentNode.insertBefore(panel,chart);
    $("mentorRun").addEventListener("click",scan);
  }
  async function getCandles(market,interval){
    const query=new URLSearchParams({market,interval});
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    let response,payload;
    try{
      response=await fetch("/api/price?"+query.toString(),{cache:"no-store",signal:controller.signal});
      payload=await response.json();
    }catch(error){
      if(error.name==="AbortError")throw new Error("Market data request timed out. No setup can be assessed.");
      throw new Error("Market data response could not be read. No setup can be assessed.");
    }finally{clearTimeout(timeout);}
    if(!response.ok||!Array.isArray(payload.values))throw new Error(payload.error||"Market data unavailable");
    if(payload.market!==market||payload.interval!==interval)throw new Error("Market data mismatch. Please scan again.");
    const fetched=Date.parse(payload.fetchedAt||"");
    if(!Number.isFinite(fetched)||Date.now()-fetched>120000||fetched>Date.now()+30000)throw new Error("Market data feed is stale or its timestamp is invalid. No setup can be assessed.");
    const ordered=payload.values.slice().reverse(),clean=[],seen=new Set();
    for(const row of ordered){
      const c={time:row.datetime||"",open:Number(row.open),high:Number(row.high),low:Number(row.low),close:Number(row.close)};
      if(![c.open,c.high,c.low,c.close].every(Number.isFinite)||c.high<c.low||c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close))continue;
      if(!c.time||seen.has(c.time))continue;
      seen.add(c.time);clean.push(c);
    }
    if(clean.length)clean.pop(); // exclude the provider's newest possibly-forming candle
    if(clean.length<35)throw new Error("Not enough valid completed "+interval+" candles.");
    for(let i=1;i<clean.length;i++){
      if(!(clean[i].time>clean[i-1].time))throw new Error("Candle timestamps are not in chronological order. No setup can be assessed.");
    }
    return clean;
  }
  function swings(data){
    const highs=[],lows=[];
    for(let i=2;i<data.length-2;i++){
      let hi=true,lo=true;
      for(let j=1;j<=2;j++){if(data[i].high<=data[i-j].high||data[i].high<=data[i+j].high)hi=false;if(data[i].low>=data[i-j].low||data[i].low>=data[i+j].low)lo=false;}
      if(hi)highs.push({i,p:data[i].high});if(lo)lows.push({i,p:data[i].low});
    }
    return{highs,lows};
  }
  function bias(data){
    const s=swings(data),h=s.highs,l=s.lows;
    if(h.length<2||l.length<2)return"UNCLEAR";
    const up=h.at(-1).p>h.at(-2).p&&l.at(-1).p>l.at(-2).p;
    const down=h.at(-1).p<h.at(-2).p&&l.at(-1).p<l.at(-2).p;
    return up?"BULLISH":down?"BEARISH":"RANGING";
  }
  // Fast directional read: recent closed-candle pressure plus short-term structure.
  // This is a bias, not a standalone instruction to enter a trade.
  function marketControl(data){
    const rows=data.slice(-8);
    if(rows.length<8)return{side:"NEUTRAL",score:0,detail:"Not enough recent candles to measure control."};
    let pressure=0,bodyTotal=0,rangeTotal=0;
    for(const c of rows){
      const range=Math.max(c.high-c.low,1e-9),body=c.close-c.open;
      const closeLocation=(c.close-c.low)/range;
      const bodyStrength=Math.min(1,Math.abs(body)/range);
      pressure+=(body>=0?1:-1)*(0.35+bodyStrength*0.65);
      pressure+=(closeLocation-0.5)*0.8;
      bodyTotal+=body;rangeTotal+=range;
    }
    const recent=rows.slice(-4),prior=rows.slice(0,4);
    const recentHigh=Math.max(...recent.map(c=>c.high)),priorHigh=Math.max(...prior.map(c=>c.high));
    const recentLow=Math.min(...recent.map(c=>c.low)),priorLow=Math.min(...prior.map(c=>c.low));
    const structureUp=recentHigh>priorHigh&&recentLow>priorLow;
    const structureDown=recentHigh<priorHigh&&recentLow<priorLow;
    const displacement=rangeTotal?bodyTotal/rangeTotal:0;
    let score=pressure/8;
    if(structureUp)score+=0.28;
    if(structureDown)score-=0.28;
    score+=displacement*0.35;
    if(score>=0.22)return{side:"BUY",score,detail:"Recent 5M candles show stronger upward pressure"+(structureUp?" with rising short-term structure":".")};
    if(score<=-0.22)return{side:"SELL",score,detail:"Recent 5M candles show stronger downward pressure"+(structureDown?" with falling short-term structure":".")};
    return{side:"NEUTRAL",score,detail:"Buyers and sellers are mixed; no side has clear control yet."};
  }
  function atr(data){
    const rows=data.slice(-15);if(rows.length<3)return null;let sum=0;
    for(let i=1;i<rows.length;i++)sum+=Math.max(rows[i].high-rows[i].low,Math.abs(rows[i].high-rows[i-1].close),Math.abs(rows[i].low-rows[i-1].close));
    return sum/(rows.length-1);
  }
  function findSweep(data){
    const end=data.length-1,from=Math.max(10,end-5);
    for(let i=end;i>=from;i--){
      const c=data[i],prior=data.slice(Math.max(0,i-10),i);
      const high=Math.max(...prior.map(x=>x.high)),low=Math.min(...prior.map(x=>x.low));
      if(c.high>high&&c.close<high)return{side:"SELL",level:high,extreme:c.high,index:i,description:"Buy-side liquidity swept; candle closed back below prior highs."};
      if(c.low<low&&c.close>low)return{side:"BUY",level:low,extreme:c.low,index:i,description:"Sell-side liquidity swept; candle closed back above prior lows."};
    }
    return null;
  }
  function findMss(data,sweep){
    if(!sweep)return null;
    const section=data.slice(0,sweep.index+1),p=swings(section),last=data.at(-1);
    if(sweep.side==="BUY"){
      const pivot=p.highs.filter(x=>x.i<sweep.index).at(-1);
      return pivot&&last.close>pivot.p?{side:"BUY",level:pivot.p}:null;
    }
    const pivot=p.lows.filter(x=>x.i<sweep.index).at(-1);
    return pivot&&last.close<pivot.p?{side:"SELL",level:pivot.p}:null;
  }
  function findFvg(data,side,afterIndex=-1){
    // Only accept an imbalance formed after the liquidity sweep.
    const start=Math.max(2,data.length-12,afterIndex+1);
    for(let i=data.length-1;i>=start;i--){
      if(side==="BUY"&&data[i].low>data[i-2].high)return{low:data[i-2].high,high:data[i].low,index:i};
      if(side==="SELL"&&data[i].high<data[i-2].low)return{low:data[i].high,high:data[i-2].low,index:i};
    }
    return null;
  }
  // A sweep + MSS + FVG is only a developing idea. Require a later
  // completed-candle return into the gap and a directional rejection.
  function confirmFvgRetest(data,fvg,side,atrValue){
    if(!fvg||!Number.isFinite(atrValue)||atrValue<=0)return{confirmed:false,reason:"No valid FVG/ATR for retest confirmation."};
    const i=data.length-1,c=data[i],zoneMid=(fvg.low+fvg.high)/2,range=c.high-c.low;
    if(i<=fvg.index)return{confirmed:false,reason:"FVG has not yet had a later candle retest."};
    if(!(c.low<=fvg.high&&c.high>=fvg.low))return{confirmed:false,reason:"Price has not returned to the FVG zone."};
    if(range<=0||range>atrValue*1.8)return{confirmed:false,reason:"Retest candle is too wide or indecisive."};
    const body=Math.abs(c.close-c.open),bodyRatio=body/range,closeLocation=(c.close-c.low)/range;
    const directional=side==="BUY"
      ? c.close>c.open&&closeLocation>=0.65
      : c.close<c.open&&closeLocation<=0.35;
    if(!directional||bodyRatio<0.4)return{confirmed:false,reason:"FVG retest lacks a strong directional rejection candle."};
    if(Math.abs(c.close-zoneMid)>atrValue*1.25)return{confirmed:false,reason:"Price has moved too far from the FVG; avoid chasing."};
    return{confirmed:true,reason:"Completed 5M candle retested the FVG and rejected in the setup direction."};
  }
  function renderFrame(key,value,note){
    const el=$("mentor"+key);if(el)el.textContent=value;
    const sub=$("mentor"+key+"Note");if(sub)sub.textContent=note;
  }
  async function scan(){
    if(state.running)return;
    const market=(window.getPiporaSelectedMarket ? window.getPiporaSelectedMarket() : "XAUUSD"),button=$("mentorRun");
    state.running=true;if(button){button.disabled=true;button.textContent="Scanning…";}
    $("mentorDecision").textContent="SCANNING";$("mentorExplanation").textContent="Loading 4H, 1H, 15M and 5M completed candles for "+market+".";
    $("mentorReasons").replaceChildren();["4h","1h","15min","5min"].forEach(tf=>renderFrame(tf,"LOADING","Checking closed candles"));
    ["mentorEntry","mentorStop","mentorTarget"].forEach(id=>$(id).textContent="—");
    try{
      const all={};
      for(const [interval,label] of FRAMES){
        all[interval]=await getCandles(market,interval);
        if(market!==((window.getPiporaSelectedMarket ? window.getPiporaSelectedMarket() : "XAUUSD")))throw new Error("Market changed during scan. Run the scan again.");
        const b=bias(all[interval]);
        renderFrame(interval,b,interval==="5min"?"Entry confirmation":interval==="15min"?"Setup context":"Directional context");
      }
      const b4=bias(all["4h"]),b1=bias(all["1h"]),b15=bias(all["15min"]),d5=all["5min"],last=d5.at(-1),sweep=findSweep(d5);
      const control=marketControl(d5);
      const controlCard=$("mentorControlCard");
      controlCard.dataset.side=control.side==="BUY"?"buy":control.side==="SELL"?"sell":"neutral";
      $("mentorControl").textContent=control.side==="BUY"?"BUYERS IN CONTROL":control.side==="SELL"?"SELLERS IN CONTROL":"BALANCED / UNCLEAR";
      $("mentorControlNote").textContent=control.detail+" This describes pressure, not a guaranteed trade."
      const mss=sweep?findMss(d5,sweep):null,fvg=sweep?findFvg(d5,sweep.side,sweep.index):null,range15=all["15min"].slice(-20);
      const hi=Math.max(...range15.map(c=>c.high)),lo=Math.min(...range15.map(c=>c.low)),mid=(hi+lo)/2;
      const zone=last.close>=mid?"PREMIUM":"DISCOUNT";
      const atr5=atr(d5),reasons=[];
      const side=sweep?.side;
      const retest=side&&fvg?confirmFvgRetest(d5,fvg,side,atr5):{confirmed:false,reason:"Waiting for sweep, MSS and FVG before retest can be assessed."};
      reasons.push("4H "+b4+" · 1H "+b1+" · 15M "+b15+".");
      reasons.push("15M price is in "+zone+" half of its recent 20-candle range.");
      reasons.push(sweep?sweep.description:"No recent 5M liquidity sweep confirmed.");
      reasons.push(mss ? mss.side+" 5M market-structure shift: close broke a prior confirmed swing." : "No 5M market-structure shift confirmed after a sweep.");
      reasons.push(fvg?(side+" 5M FVG detected."):"No recent 5M FVG found in the scan window.");
      reasons.push(retest.reason);
      // Always show the clearest directional call when 5M control is decisive.
      // Keep entry readiness separate: a BUY/SELL bias is not permission to chase price.
      let decision="WAIT",tone="wait",explanation="No side has enough evidence yet. Wait for clearer market control.";
      const higherBullish=b4==="BULLISH"||b1==="BULLISH";
      const higherBearish=b4==="BEARISH"||b1==="BEARISH";
      if(control.side==="BUY"&&higherBearish&&b15!=="BULLISH"){
        decision="BULLISH RETRACEMENT";tone="wait";
        explanation="5M buyers are showing short-term pressure, but the 4H/1H context is bearish. Treat this as a possible retracement, not a BUY signal. Wait for higher-timeframe alignment and a confirmed 5M setup.";
      }else if(control.side==="SELL"&&higherBullish&&b15!=="BEARISH"){
        decision="BEARISH PULLBACK";tone="wait";
        explanation="5M sellers are showing short-term pressure, but the 4H/1H context is bullish. This may be only a pullback. Do not treat it as a SELL signal; wait for the bullish context to fail and for a confirmed 5M setup.";
      }else if(control.side==="BUY"){
        decision="BUY WATCH";tone="wait";
        explanation="Buyers currently have the stronger 5M pressure. Look for a pullback and bullish confirmation; do not buy an extended candle.";
      }else if(control.side==="SELL"){
        decision="SELL WATCH";tone="wait";
        explanation="Sellers currently have the stronger 5M pressure. Look for a retest and bearish confirmation; do not sell an extended candle.";
      }
      const higherOpposes=(side==="BUY"&&(b4==="BEARISH"||b1==="BEARISH"))||(side==="SELL"&&(b4==="BULLISH"||b1==="BULLISH"));
      const setupOpposes=(side==="BUY"&&b15==="BEARISH")||(side==="SELL"&&b15==="BULLISH");
      const correctHalf=(side==="BUY"?last.close<=mid:last.close>=mid);
      const candidateEntry=fvg?(fvg.low+fvg.high)/2:NaN;
      const candidateStop=sweep&&Number.isFinite(atr5)&&atr5>0
        ?(side==="BUY"?sweep.extreme-atr5*0.15:sweep.extreme+atr5*0.15):NaN;
      const candidateRisk=Math.abs(candidateEntry-candidateStop);
      const stopOnCorrectSide=side==="BUY"?candidateStop<fvg?.low:candidateStop>fvg?.high;
      const riskWithinBounds=Number.isFinite(candidateRisk)&&atr5>0&&candidateRisk>=atr5*0.1&&candidateRisk<=atr5*2.5;
      const levelsValid=Boolean(fvg&&sweep&&Number.isFinite(candidateEntry)&&Number.isFinite(candidateStop)&&stopOnCorrectSide&&riskWithinBounds);
      if(sweep&&mss&&fvg&&mss.side===side&&!higherOpposes&&!setupOpposes&&correctHalf&&retest.confirmed&&levelsValid){
        decision=side+" ENTRY CONFIRMED";tone=side==="BUY"?"buy":"sell";
        explanation="A liquidity sweep, 5M structure shift, post-sweep FVG, aligned higher-timeframe context and completed-candle FVG rejection are present. Stop distance also passed PIPORA's volatility and direction checks. This is not a guarantee; check spread, news and broker execution.";
        const entryLow=fvg.low,entryHigh=fvg.high,entry=candidateEntry;
        const stop=candidateStop,risk=candidateRisk,target=side==="BUY"?entry+2*risk:entry-2*risk;
        $("mentorEntry").textContent=fmt(entryLow,digitsFor(market))+" – "+fmt(entryHigh,digitsFor(market));
        $("mentorStop").textContent=fmt(stop,digitsFor(market));
        $("mentorTarget").textContent=fmt(target,digitsFor(market))+" (2R reference)";
      }else if(sweep&&mss&&fvg&&retest.confirmed&&!levelsValid){
        decision="WAIT — INVALID RISK LEVELS";tone="wait";
        explanation="The pattern appeared, but the proposed stop is on the wrong side of the entry or its distance is outside PIPORA's volatility limits. No entry or target is provided.";
      }else if(sweep&&mss&&fvg&&(higherOpposes||setupOpposes)){
        explanation="A 5M pattern appeared, but the higher-timeframe or 15M context conflicts. Treat it as a countertrend idea and stand aside until context improves.";
      }else if(sweep&&mss&&fvg&&!retest.confirmed){
        explanation="The sweep, structure shift and FVG are present, but entry confirmation is missing: "+retest.reason+" Keep this on watch; do not enter yet.";
      }else if(sweep&&mss&&!fvg){
        explanation="A liquidity sweep and possible 5M structure shift are present, but no recent fair value gap was found. Wait for a clearer retracement area.";
      }
      if(sweep&&side==="BUY"&&!correctHalf)reasons.push("Caution: bullish idea is not in the 15M discount half.");
      if(sweep&&side==="SELL"&&!correctHalf)reasons.push("Caution: bearish idea is not in the 15M premium half.");
      const entryCard=$("mentorEntryCard");
      if(decision.startsWith("BUY")){
        entryCard.dataset.side="buy";$("mentorEntryStatus").textContent=decision.includes("CONFIRMED")?"BUY ENTRY CONFIRMED":"BUY WATCH — NO ENTRY";
        $("mentorEntryNote").textContent=decision.includes("CONFIRMED")?"5M FVG retest rejection is confirmed on a closed candle. Verify spread, news and risk.":"Directional pressure exists, but the full entry trigger is not confirmed. Wait; do not chase.";
      }else if(decision.startsWith("SELL")){
        entryCard.dataset.side="sell";$("mentorEntryStatus").textContent=decision.includes("CONFIRMED")?"SELL ENTRY CONFIRMED":"SELL WATCH — NO ENTRY";
        $("mentorEntryNote").textContent=decision.includes("CONFIRMED")?"5M FVG retest rejection is confirmed on a closed candle. Verify spread, news and risk.":"Directional pressure exists, but the full entry trigger is not confirmed. Wait; do not chase.";
      }else{
        entryCard.dataset.side="neutral";$("mentorEntryStatus").textContent=control.side==="BUY"?"WAIT — BULLISH BIAS":control.side==="SELL"?"WAIT — BEARISH BIAS":"WAIT — NO CLEAR EDGE";
        $("mentorEntryNote").textContent=control.side==="BUY"?"Buyers have pressure, but entry confirmation is not ready. Avoid chasing price.":control.side==="SELL"?"Sellers have pressure, but entry confirmation is not ready. Avoid chasing price.":"No clean directional edge and entry confirmation yet.";
      }
      $("mentorVerdict").dataset.tone=tone;$("mentorDecision").textContent=decision;$("mentorExplanation").textContent=explanation;
      const list=$("mentorReasons");reasons.forEach(reason=>{const li=document.createElement("li");li.textContent=reason;list.appendChild(li);});
      $("mentorUpdated").textContent="Scanned "+market+" · "+new Date().toLocaleString("en-NG",{timeZone:"Africa/Lagos"})+" · closed candles only · BUY/SELL only after sweep + MSS + FVG retest rejection. Spread, news and broker execution still need checking.";
      state.lastMarket=market;
    }catch(error){
      $("mentorVerdict").dataset.tone="wait";$("mentorDecision").textContent="SCAN INCOMPLETE";$("mentorExplanation").textContent=error.message+" No setup decision is available.";
      const li=document.createElement("li");li.textContent="Data incomplete; no BUY or SELL setup can be assessed."; $("mentorReasons").replaceChildren(li);
      ["4h","1h","15min","5min"].forEach(tf=>renderFrame(tf,"—","Data unavailable"));
    }finally{state.running=false;if(button){button.disabled=false;button.textContent="Scan this market";}}
  }
  document.addEventListener("DOMContentLoaded",()=>{
    mount();
    document.querySelectorAll('[data-market]').forEach(button=>button.addEventListener("click",()=>setTimeout(()=>{if($("market")?.classList.contains("active"))scan();},500)));
    const observer=new MutationObserver(()=>{if($("market")?.classList.contains("active")&&state.lastMarket!==((window.getPiporaSelectedMarket ? window.getPiporaSelectedMarket() : "XAUUSD"))&&!state.running)scan();});
    const page=$("market");if(page)observer.observe(page,{attributes:true,attributeFilter:["class"]});
    setTimeout(()=>{if($("market")?.classList.contains("active"))scan();},1200);
    // Refresh the selected market periodically while the app is open.
    setInterval(()=>{if(document.visibilityState==="visible"&&$("market")?.classList.contains("active")&&!state.running)scan();},60000);
  });
})();