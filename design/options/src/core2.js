/* B2 fork of core.js, so A, B and C stay as they were. Adds the upload flow, the pop-up review and the extra pages.
   Original note: shared by the three mockups: made-up data, calculations, chart primitives, review logic.
   Every merchant, person, ticker and amount is invented. Money is integer cents. */
"use strict";
const CATS = {
  food:["Food & Drinks","1","FD"], groc:["Groceries","2","GR"], trans:["Transport","3","TR"], shop:["Shopping","4","SH"],
  care:["Personal Care","5","PC"], ent:["Entertainment","6","EN"], subs:["Subscriptions & Phone","7","SP"], drive:["Driving Lessons","8","DL"],
  gifts:["Gifts","9","GF"], fam:["Family & Friends","0","FF"], cash:["Cash","C","CA"], inv:["Investment","I","IV"], fees:["Fees","F","FE"], misc:["Miscellaneous","X","MI"],
  salary:["Salary","1","SA"], family:["Family","2","FA"], interest:["Interest & Cashback","3","IC"], miscin:["Miscellaneous","4","MI"],
  unrev:["Not reviewed yet","","??"], kept:["Kept in the bank","","KP"], bal:["Taken from balance","","BL"] };
const SPEND = ["food","groc","trans","shop","care","ent","subs","drive","gifts","fam","cash","inv","fees","misc"];
const INCOME = ["salary","family","interest","miscin"];
const cn = c => CATS[c][0], col = c => CATS[c][3]||`var(--c-${c})`;
const ACC = { ocbc:"OCBC", dbs:"DBS" };
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONL = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const ALLM = ["2025-11","2025-12","2026-01","2026-02","2026-03","2026-04","2026-05","2026-06","2026-07","2026-08","2026-09","2026-10"];
let MONTHS = ALLM.slice(0,-1); // October arrives with the upload
const p2 = n => String(n).padStart(2,"0");
const dim = m => new Date(Date.UTC(+m.slice(0,4), +m.slice(5), 0)).getUTCDate();
const dow = d => (new Date(d+"T00:00:00Z").getUTCDay()+6)%7;
const DOW = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const addD = (d,n) => new Date(Date.parse(d+"T00:00:00Z")+n*864e5).toISOString().slice(0,10);
const mName = (m,l) => (l?MONL:MON)[+m.slice(5)-1];
const mFull = m => mName(m,1)+" "+m.slice(0,4);
const dF = d => +d.slice(8)+" "+mName(d.slice(0,7));
const dFy = d => dF(d)+" "+d.slice(0,4);
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const num = c => (c<0?"\u2212":"")+(Math.abs(c)/100).toLocaleString("en-SG",{minimumFractionDigits:2,maximumFractionDigits:2});
const S = c => (c<0?"\u2212":"")+"S$"+num(Math.abs(c)), U = c => (c<0?"\u2212":"")+"US$"+num(Math.abs(c));
const short = c => { const v=Math.abs(c)/100; return v>=10000 ? (v/1000).toFixed(v%1000?1:0)+"k" : Math.round(v).toLocaleString("en-SG"); };
const sum = (a,f) => a.reduce((s,x)=>s+(f?f(x):x),0);
const pct = (a,b) => b ? (100*a/b).toFixed(1) : "0.0";

/* ------------------------------------------------------------ investments */
const DEP={};
const buildInv = upto => {
  const deposits = [["2026-02-05",40000],["2026-03-09",60000],["2026-04-07",50000],["2026-05-06",70000],["2026-06-08",60000],["2026-07-07",80000],
    ["2026-08-05",50000],["2026-08-19",30000],["2026-09-08",90000],["2026-10-06",70000],["2026-10-20",25000]].map(([date,c])=>DEP[date]||=({date,c})).filter(x=>x.date<=upto);
  const fx = [["2026-02-06",38000,"1.2860"],["2026-03-10",58000,"1.2912"],["2026-04-08",45000,"1.3018"],["2026-05-07",70000,"1.2985"],["2026-06-09",55000,"1.2877"],
    ["2026-07-08",80000,"1.2806"],["2026-08-06",74000,"1.2841"],["2026-09-09",82000,"1.2779"],["2026-10-07",84000,"1.2823"]]
    .map(([date,sgd,rate])=>({date,sgd,rate,usd:Math.round(sgd/+rate)})).filter(x=>x.date<=upto);
  const allT = [["2026-02-09","WRLD",2,11840],["2026-03-11","WRLD",3,12015],["2026-03-24","DIVI",2,3120],["2026-04-09","NIMB",1,24360],["2026-04-22","DIVI",2,3085],
    ["2026-05-08","WRLD",4,12190],["2026-06-10","NIMB",1,25105],["2026-06-25","WRLD",1,12240],["2026-07-09","WRLD",3,12402],["2026-07-21","HARB",3,6410],
    ["2026-08-07","NIMB",1,25980],["2026-08-20","WRLD",2,12355],["2026-09-10","WRLD",4,12610],["2026-09-23","DIVI",3,3204],["2026-10-08","NIMB",1,26240],["2026-10-08","WRLD",2,12744],["2026-10-21","HARB",1,6585]]
    .map(([date,t,sh,price],i)=>{ const amt=sh*price, comm=99, plat=100, set=i%4===2?1:0, gst=18; return {date,t,sh,price,amt,comm,plat,set,gst,fees:comm+plat+set+gst,total:amt+comm+plat+set+gst}; }), trades=allT.filter(x=>x.date<=upto);
  const rebates = [["2026-02-09","Order Rebate",199],["2026-03-11","Order Rebate",199],["2026-03-24","Coupon Rebate",500],["2026-04-09","Order Rebate",199],["2026-05-08","Order Rebate",199],
    ["2026-06-10","Coupon Rebate",800],["2026-07-09","Order Rebate",199],["2026-08-20","Coupon Rebate",300],["2026-09-10","Order Rebate",199],["2026-10-08","Order Rebate",199],["2026-10-21","Order Rebate",199]]
    .map(([date,type,c])=>{ const on=trades.filter(t=>t.date===date); return {date,type,c,t:on.length===1?on[0].t:null,sug:on.length>1?on[0].t:null}; }).filter(x=>x.date<=upto);
  const divs = [["2026-06-26","WRLD",486],["2026-07-02","DIVI",212],["2026-09-25","WRLD",690],["2026-10-02","DIVI",371]].map(([date,t,g])=>{const tax=Math.round(g*.3);return {date,t,g,tax,net:g-tax};}).filter(x=>x.date<=upto);
  const names = {WRLD:"World Index ETF",NIMB:"Nimbus Software",DIVI:"Dividend Leaders ETF",HARB:"Quayside Logistics"};
  const invested = sum(trades,t=>t.amt);
  const tick = Object.keys(names).map(t=>{ const r=trades.filter(x=>x.t===t); return {t,name:names[t],sh:sum(r,x=>x.sh),amt:sum(r,x=>x.amt),fees:sum(r,x=>x.fees),div:sum(divs.filter(d=>d.t===t),d=>d.net),buys:r.length}; })
    .map(x=>({...x,avg:Math.round(x.amt/x.sh),pct:pct(x.amt,invested)})).sort((a,b)=>b.amt-a.amt);
  const T = {dep:sum(deposits,d=>d.c),sgdOut:sum(fx,f=>f.sgd),usdIn:sum(fx,f=>f.usd),reb:sum(rebates,r=>r.c),fees:sum(trades,t=>t.fees),div:sum(divs,d=>d.net),invested};
  T.sgdLeft=T.dep-T.sgdOut; T.net=T.fees-T.reb; T.usdLeft=T.usdIn+T.reb+T.div-T.invested-T.fees;
  const months = ALLM.slice(3).filter(m=>m+"-01"<=upto).map(m=>{ const f=a=>a.filter(x=>x.date.startsWith(m)); return {m,dep:sum(f(deposits),d=>d.c),fees:sum(f(trades),t=>t.fees),reb:sum(f(rebates),r=>r.c)}; });
  let run=0; const over = trades.map(t=>({date:t.date,t:t.t,add:t.amt,v:run+=t.amt}));
  return {deposits,fx,trades,rebates,divs,tick,T,months,over,names,upto};
};
let INV = buildInv("2026-10-31");

/* ------------------------------------------------------------ bank rows */
let _s = 20417; const rnd = () => { _s=(_s*1664525+1013904223)>>>0; return _s/4294967296; };
const between = (a,b) => Math.round((a+(b-a)*rnd())*10)*10;
const OPEN = {ocbc:421035, dbs:684020};
/** The bank's own text for a row: 2 to 6 lines, a different shape per bank and payment type. */
function rawOf(t) { const U=t.m.toUpperCase(), D=addD(t.date,-1), dmy=`${D.slice(8)}/${D.slice(5,7)}/${D.slice(2,4)}`, ref=String(10000000+(t.id*7919393)%89999999), ymd=t.date.replace(/-/g,""), inn=t.dir==="in";
  if (t.acct==="dbs") return ({Interest:"Interest Earned","To my OCBC account":`Funds Transfer\nTo: OCBC 0417\nREF ${ref}`,"Lumen Studio":`GIRO Salary\nLUMEN STUDIO\nPAYROLL ${ymd.slice(0,6)}`})[t.m]||(t.pay==="Debit card"?`Debit Card Transaction\n${U} SI SGP ${D.slice(8)}${mName(D.slice(0,7)).toUpperCase()}\n4628-XXXX-XXXX-8826`:t.pay==="PayNow"?`FAST Payment / Receipt\nPayNow Transfer ${ref}\n${inn?"From":"To"}: ${U}\nOTHR ${t.memo||"Other"}`:t.pay==="Bank transfer"?`FAST Payment / Receipt\n${U}\nREF ${ref}`:`Point-of-Sale Transaction\nNETS ${ref}\n${U}`);
  return ({Interest:"INTEREST CREDIT","Card cashback":`CASH REBATE\n${mName(t.date.slice(0,7)).toUpperCase()} ${t.date.slice(0,4)}\nxx-0417`,"Conversion fee":`CCY CONVERSION FEE\n${dmy}\nxx-0417`,"From my DBS account":`FAST PAYMENT\nFROM DBS 8826\nREF ${ref}`,"ATM withdrawal":`CASH WITHDRAWAL ATM\n${dmy} 18:42\nATM 0381 HARBOUR MRT`})[t.m]
   ||(t.pay==="Debit card"?`DEBIT PURCHASE\n${dmy}\nxx-0417 ${U} S${t.fx?`\nGEORGE TOWN      MY${t.fx.length>3?"\n"+t.fx:""}`:""}`:t.pay==="NETS QR"?`NETS QR\n${ref}\nNETS QR PURCHASE\n${U}`:t.pay==="NETS"?`POS PURCHASE NETS\n${dmy} 14:32\n${ref}\n${U}`:t.pay==="GIRO"?`IBG GIRO\n${U}\nBILL ${ref}`:t.pay==="Bank transfer"?`FUND TRANSFER\n${U}\nREF ${ref}`
   :t.person?`FAST PAYMENT\nOTHR-${t.memo||"Other"}\nPAYNOW TRANSFER\n${inn?"FROM":"TO"} ${U}\nVIA MOBILE NUMBER\nREF ${ymd}${ref.slice(0,6)}`:`FAST PAYMENT\nPAYNOW TRANSFER\nTO ${U}\nVIA UEN\nREF ${ymd}${ref.slice(0,6)}`); }
let TX = [], ALLTX = [], CARDS = [];
(() => {
  const M = {
    food:[["Kopi Lantern",1.6,5.8,"NETS QR"],["Nasi Corner",4.5,8.2,"NETS QR"],["Bao & Broth",8,17,"Debit card"],["Paper Crane Noodles",6.5,13,"Debit card"],["Little Oven Bakery",3,9.6,"Debit card"],["Moonrise Dessert",5,12,"NETS QR"],["Satay Junction",11,26,"PayNow"]],
    groc:[["Greenleaf Mart",14,52,"Debit card"],["Daily Basket",6,24,"NETS"],["Harbour Provisions",12,40,"Debit card"]],
    trans:[["CityRail Tap",1.8,6.4,"Debit card"],["CityRail Tap",1.8,6.4,"Debit card"],["CityRail Tap",1.8,6.4,"Debit card"],["Hopp Ride",8,21,"Debit card"]],
    shop:[["Threadbare",24,78,"Debit card"],["Nook Living",12,64,"Debit card"],["Pixel Depot",19,120,"Debit card"]],
    care:[["Clove Barbers",18,24,"PayNow"],["Wellspring Pharmacy",6,28,"NETS"]],
    ent:[["Starlight Cinemas",12,29,"Debit card"],["Boulder Barn",22,28,"PayNow"]],
    gifts:[["Petal & Twine",22,58,"Debit card"]], fam:[["Arun Dev",8,40,"PayNow"],["Mei Tan",8,34,"PayNow"],["Sofia Reyes",10,45,"PayNow"]] };
  const N = {food:27,groc:6,trans:14,shop:2,care:2,ent:2,gifts:1,fam:3};
  const persons = new Set(["Arun Dev","Mei Tan","Sofia Reyes","Hakim Noor","Aunt Wai Han"]);
  const id = {n:0}, per=n=>`${n} is a person. The app always asks about people, however often you have paid them.`;
  const add = o => { const t={id:++id.n,dir:"out",treat:"normal",acct:"ocbc",pb:0,rev:true,auto:false,person:persons.has(o.m),...o}; ALLTX.push(t); return t; };
  ALLM.forEach((m,i) => {
    const d = n => m+"-"+p2(Math.min(n,dim(m))), last = i===11;
    const busy = [1.02,1.22,.94,.98,1.0,.9,1.04,1.12,1.0,.94,1.08,1.0][i];
    for (const c in N) { let n=Math.round(N[c]*busy*(c==="gifts"?(m==="2025-12"?3:rnd()):1)); if (last&&c==="fam") n=2; if (last&&c==="shop") n=1;
      for (let k=0;k<n;k++) { let x=M[c][Math.floor(rnd()*M[c].length)]; if (last&&(x[0]==="Harbour Provisions"||x[0]==="Pixel Depot")) x=M[c][0]; let day=1+Math.floor(rnd()*dim(m)); if (c==="food"&&rnd()<.25) { while (dow(d(day))<4) day=1+Math.floor(rnd()*dim(m)); }
        add({date:d(day),m:x[0],cat:c,c:between(x[1],x[2]),pay:x[3],acct:(c==="groc"||c==="shop"?rnd()<.45:rnd()<.12)?"dbs":"ocbc"}); } }
    [["Pulse Mobile",1800,3],["Streambox",1398,8],["Tunely",1098,14],["CloudNook",398,19]].forEach(([n,c,k])=>add({date:d(k),m:n,cat:"subs",c,pay:n==="Pulse Mobile"?"GIRO":"Debit card"}));
    if (i>=4) for (let k=0,n=[2,2,3,3,4,3,2,2][i-4];k<n;k++) add({date:d(4+k*7),m:"Kerbside Driving School",cat:"drive",c:7840,pay:"PayNow"});
    for (let k=0,n=1+(i%3===1);k<n;k++) add({date:d(6+k*13),m:"ATM withdrawal",cat:"cash",c:k?5000:8000,pay:"ATM",sys:1});
    if ([1,4,7,9].includes(i)) { const t=add({date:d(17),m:"Straits View Hotel Cafe",cat:"food",c:between(22,44),pay:"Debit card",fx:"MYR"}); add({date:d(17),m:"Conversion fee",cat:"fees",c:Math.max(25,Math.round(t.c*.01)),pay:"System",sys:1}); }
    add({date:d(25),dir:"in",m:"Lumen Studio",cat:"salary",c:i>=8?346000:328000,pay:"GIRO",acct:"dbs"});
    if (i%2) add({date:d(12),dir:"in",m:"Aunt Wai Han",cat:"family",c:i===3?30000:15000,pay:"PayNow"});
    add({date:d(31),dir:"in",m:"Interest",cat:"interest",c:1100+Math.round(rnd()*420),pay:"System",acct:"dbs",sys:1});
    add({date:d(28),dir:"in",m:"Card cashback",cat:"interest",c:380+Math.round(rnd()*500),pay:"System",sys:1});
    const mv=[200000,230000,190000,210000,250000,240000,260000,270000,280000,250000,260000,240000][i];
    add({date:d(26),m:"To my OCBC account",treat:"own",c:mv,pay:"Bank transfer",acct:"dbs",cat:null});
    add({date:d(27),dir:"in",m:"From my DBS account",treat:"own",c:mv,pay:"Bank transfer",cat:null});
    if ([3,7,11].includes(i)) { add({date:d(11),dir:"in",m:"Aunt Wai Han",treat:"pass",c:42000,pay:"PayNow",cat:null}); add({date:d(13),m:"Aunt Wai Han",treat:"pass",c:42000,pay:"PayNow",cat:null}); }
    const e=add({date:d(20),m:"Satay Junction",cat:"food",c:4260+i*30,pay:"PayNow",pb:1650}); add({date:d(21),dir:"in",m:"Mei Tan",treat:"payback",c:1650,pay:"PayNow",cat:null,forTx:e.id});
    INV.deposits.filter(x=>x.date.startsWith(m)).forEach(x=>{ const t=add({date:addD(x.date,1),m:"Tiger Brokers",cat:"inv",treat:"inv",c:x.c,pay:"Bank transfer",acct:m==="2026-04"?"dbs":"ocbc",sys:1}); x.tx=t; });
    if (i===9) add({date:d(8),m:"Pixel Depot",cat:"shop",c:3490,pay:"Debit card",acct:"dbs",hand:1});
    if (i===10) { add({date:d(12),m:"Harbour Provisions",cat:"shop",c:2270,pay:"Debit card",hand:1}); add({date:d(14),m:"Pixel Depot",cat:"gifts",c:4500,pay:"Debit card",acct:"dbs",hand:1}); add({date:d(21),m:"Harbour Provisions",cat:"groc",c:3140,pay:"Debit card",hand:1}); }
    // how each row was filed: people always by hand; the app's share grows month by month
    const rows=ALLTX.filter(t=>t.date.startsWith(m)), seen={}; rows.forEach(t=>seen[t.m]=(seen[t.m]||0)+1);
    const ok=rows.filter(t=>!t.person&&t.treat!=="own"&&!t.hand).sort((a,b)=>(b.sys?1:0)-(a.sys?1:0)||seen[b.m]-seen[a.m]||a.id-b.id);
    const want = last ? rows.length-11 : Math.round(rows.length*[.09,.24,.33,.39,.45,.49,.52,.55,.57,.6,.63][i]);
    ok.slice(0,want).forEach(t=>t.auto=true);
    if (last) { rows.forEach(t=>t.auto=!t.person&&t.treat!=="own"); const own=rows.filter(t=>t.treat==="own");
      let hand=rows.filter(t=>t.person).concat(own[0]); const pick=rows.filter(t=>t.auto&&!t.sys&&["Boulder Barn","Clove Barbers","Bao & Broth","Satay Junction","Threadbare","Nook Living"].includes(t.m));
      while (hand.length<11) { const x=pick.splice(Math.floor(pick.length/2),1)[0]; hand.push(x); x.why=`You switched on "always ask me" for ${x.m}. Your last choice is selected.`; x.sug=x.cat; x.ask=1; }
      hand=hand.slice(0,11); own[1].sib=1; own[0].pair=own[1];
      const ex=rows.find(t=>t.pb); if (ex) ex.pb=0;
      [...hand,own[1]].forEach(t=>{ t.auto=false; t.ans={cat:t.cat,treat:t.treat}; if (t.forTx) { t.ans.link={[t.forTx]:t.c}; }
        if (t.person) t.why=per(t.m)+(t.treat==="payback"?" If this repays you, mark it as a payback.":""); if (t.treat==="own") { t.sugT="own"; t.why="The same amount left DBS on 26 Oct and reached OCBC on 27 Oct. It looks like a move between your own accounts, so that is selected."; }
        t.rev=false; t.cat=null; t.treat="normal"; });
      CARDS=hand; }
  });
  const ANS={"Harbour Provisions":"groc","Arun Dev":"fam","Sofia Reyes":"fam","Mei Tan":"fam","Aunt Wai Han":"fam","Tidepool Aquarium":"ent","Corner Press Books":"shop","Fernway Clinic":"care","Pixel Depot":"gifts","Papercut Studio":"gifts","Velvet Records":"ent","Nook Living Outlet":"shop","Puddle & Paw":"misc"};
  const O = (day,m,c,pay,why,o={}) => { const t=add({date:"2026-10-"+p2(day),m,c:c,pay,cat:null,rev:false,why,...o}); t.ans={cat:t.dir==="in"?"miscin":ANS[m]||"food",treat:"normal",skip:m==="Puddle & Paw"||m==="Hakim Noor"}; CARDS.push(t); return t; };
  const isNew="First time you have paid this merchant, so nothing is selected.";
  O(10,"Harbour Provisions",3860,"Debit card","You have filed this shop as Shopping (12 Sep) and as Groceries (21 Sep). The most recent choice is selected.",{sug:"groc"});
  O(10,"Arun Dev",1800,"PayNow",per("Arun Dev"),{memo:"badminton court"});
  O(11,"Lime & Lentil",890,"NETS QR",isNew+" It appears 4 times in this upload. File it once and the other 3 follow.");
  [[16,750],[19,920],[23,890]].forEach(([d,c])=>add({date:"2026-10-"+d,m:"Lime & Lentil",c,pay:"NETS QR",cat:null,rev:false,sib:1}));
  O(12,"Kopi Lantern Express",540,"NETS QR","New, but the name is close to Kopi Lantern, which you filed as Food & Drinks on {Kopi Lantern}.",{sug:"food"});
  O(12,"Mei Tan",2200,"PayNow",per("Mei Tan")+" If this repays you, mark it as a payback.",{dir:"in",memo:"thanks for sat!"});
  O(13,"Juniper Table",1840,"Debit card",isNew,{acct:"dbs"});
  O(14,"Tidepool Aquarium",2200,"Debit card",isNew);
  O(15,"Corner Press Books",1990,"Debit card",isNew);
  O(16,"Sofia Reyes",1550,"PayNow",per("Sofia Reyes"),{memo:"Concert snacks"});
  O(17,"Penang Street Kitchen",1897,"Debit card",isNew,{fx:"MYR 62.00"});
  O(18,"Fernway Clinic",1850,"NETS",isNew);
  O(18,"Hakim Noor",1450,"PayNow",per("Hakim Noor"),{dir:"in",memo:"Other"});
  O(19,"Pixel Depot",2990,"Debit card","You have filed this shop as Shopping (8 Aug) and as Gifts (14 Sep). The most recent choice is selected.",{sug:"gifts",acct:"dbs"});
  O(21,"Papercut Studio",1280,"Debit card",isNew);
  O(22,"Ember Grill",2260,"Debit card",isNew);
  O(23,"Mei Tan",1200,"PayNow",per("Mei Tan"),{memo:"cab home"});
  O(24,"Velvet Records",2100,"Debit card",isNew);
  O(25,"Nook Living Outlet",1450,"Debit card","New, but the name is close to Nook Living, which you filed as Shopping on {Nook Living}.",{sug:"shop",acct:"dbs"});
  O(29,"Puddle & Paw",1620,"NETS QR",isNew);
  O(30,"Aunt Wai Han",2000,"PayNow",per("Aunt Wai Han"),{memo:"fruits for Grandma"});
  CARDS.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.id-b.id);
  ALLTX.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.id-b.id);
  const first={}, bal={...OPEN};
  ALLTX.forEach(t=>{ bal[t.acct]+=t.dir==="in"?t.c:-t.c; t.bal=bal[t.acct];
    t.raw=rawOf(t);
    if (t.auto) t.reason = t.sys ? (t.cat==="inv"?"Money to Tiger Brokers is always Investment":`${t.m} is always filed as ${cn(t.cat)}`) : t.cat ? `You filed ${t.m} as ${cn(t.cat)} on ${dFy(first[t.m]||t.date)}` : "";
    else if (t.rev) t.reason="Filed by you";
    if (!first[t.m]&&t.cat) first[t.m]=t.date; if (t.why) t.why=t.why.replace(/\{(.+?)\}/,(_,m)=>dFy(first[m])); });
  // DBS statement for April 2026 was never uploaded: its rows are unknown to the app
  TX = ALLTX.filter(t=>!(t.acct==="dbs"&&t.date.startsWith("2026-04"))&&t.date<"2026-10-01");
  INV = buildInv("2026-09-30");
})();
let LOADED=false;
/** What saving the three October statements does. */
function loadOct() { if (LOADED) return; LOADED=true; MONTHS=[...ALLM]; TX=ALLTX.filter(t=>!(t.acct==="dbs"&&t.date.startsWith("2026-04"))); INV=buildInv("2026-10-31"); st.mode="month"; st.month="2026-10"; st.to="2026-10-31"; }
const MISSING = [{acct:"dbs",m:"2026-04"}];

/* ------------------------------------------------------------ calculations */
const counts = t => t.treat==="inv" ? "inv" : t.treat!=="normal" ? null : t.dir==="in" ? "in" : "spent";
const val = t => counts(t)==="spent" ? t.c-t.pb : counts(t) ? t.c : 0;
const catOf = t => t.rev ? t.cat : "unrev";
const parts = t => t.split&&t.rev ? (r=>t.split.map((p,i)=>{const c=i===t.split.length-1?r:Math.round(p.c*val(t)/t.c);r-=c;return {cat:p.cat,c};}))(val(t)) : [{cat:catOf(t),c:val(t)}];
const st = {screen:"dash",theme:null,acct:"all",mode:"month",month:"2026-09",from:"2026-07-01",to:"2026-09-30",year:"2026",trend:"all",tab:null,itab:"trades"};
function range() {
  if (st.mode==="month") return [st.month+"-01",st.month+"-"+p2(dim(st.month))];
  if (st.mode==="year") { const ms=MONTHS.filter(m=>m.startsWith(st.year)); return [ms[0]+"-01",ms.at(-1)+"-"+p2(dim(ms.at(-1)))]; }
  return [st.from,st.to];
}
const sel = (f) => TX.filter(t=>(!f.acct||f.acct==="all"||t.acct===f.acct)&&(!f.from||t.date>=f.from)&&(!f.to||t.date<=f.to)&&(!f.k||counts(t)===f.k)
  &&(!f.cat||parts(t).some(p=>p.cat===f.cat))&&(!f.m||t.m===f.m)&&(!f.pay||t.pay===f.pay)&&(!f.unrev||!t.rev)&&(!f.auto||t.auto)&&(!f.treat||t.treat===f.treat));
const total = (k,f) => sum(sel({...f,k}),val);
function metrics() {
  const [from,to]=range(), A=st.acct, base={acct:A,from,to}, rows=sel(base), lastM=to.slice(0,7);
  let pf,pt; if (st.mode==="month") { const i=MONTHS.indexOf(st.month); if (i>0) { pf=MONTHS[i-1]+"-01"; pt=MONTHS[i-1]+"-"+p2(dim(MONTHS[i-1])); } }
  else { const n=Math.round((Date.parse(to)-Date.parse(from))/864e5)+1; pt=addD(from,-1); pf=addD(from,-n); if (pf<"2025-11-01") pf=null; }
  const head=f=>({spent:total("spent",f),in:total("in",f),inv:total("inv",f)});
  const group=(k,key,f=base)=>{ const o={}; sel({...f,k}).forEach(t=>(key==="cat"?parts(t):[{cat:t[key],c:val(t)}]).forEach(p=>{const g=o[p.cat]||=({k:p.cat,c:0,n:0});g.c+=p.c;g.n++;})); return Object.values(o).sort((a,b)=>b.c-a.c); };
  const h=head(base), prev=pf?{...head({acct:A,from:pf,to:pt}),from:pf,to:pt,cat:Object.fromEntries(group("spent","cat",{acct:A,from:pf,to:pt}).map(x=>[x.k,x.c]))}:null;
  const months=MONTHS.filter(m=>m<=lastM).map(m=>{ const f={acct:A,from:m+"-01",to:m+"-31"}, r=sel(f); return {m,f,...head(f),cat:Object.fromEntries(group("spent","cat",f).map(x=>[x.k,x.c])),n:r.length,auto:r.length?+pct(r.filter(t=>t.auto).length,r.length):null,an:r.filter(t=>t.auto).length}; });
  const cum=m=>{ if (!m) return []; let s=0; const by={}; sel({acct:A,from:m+"-01",to:m+"-31",k:"spent"}).forEach(t=>by[t.date]=(by[t.date]||0)+val(t)); return Array.from({length:dim(m)},(_,i)=>s+=by[m+"-"+p2(i+1)]||0); };
  const li=MONTHS.indexOf(lastM), daily={}; sel({acct:A,k:"spent"}).forEach(t=>{const g=daily[t.date]||=({c:0,n:0});g.c+=val(t);g.n++;});
  const bal=Object.keys(ACC).map(a=>{ let m=lastM; if (to<lastM+"-"+p2(dim(lastM))) m=MONTHS[li-1]||null; while (m&&MISSING.some(x=>x.acct===a&&x.m===m)) m=MONTHS[MONTHS.indexOf(m)-1];
    const asOf=m?m+"-"+p2(dim(m)):null, r=asOf?ALLTX.filter(t=>t.acct===a&&t.date<=asOf):[]; return {a,asOf,c:asOf?(r.length?r.at(-1).bal:OPEN[a]):0}; });
  const own=rows.filter(t=>t.treat==="own"), un=rows.filter(t=>!t.rev), ps=rows.filter(t=>t.treat==="pass");
  return {from,to,base,lastM,prevM:MONTHS[li-1]||null,h,prev,cats:group("spent","cat").sort((a,b)=>(a.k==="unrev")-(b.k==="unrev")||b.c-a.c),inc:group("in","cat"),months,cur:cum(lastM),last:cum(MONTHS[li-1]),daily,
    merch:group("spent","m").slice(0,8),byAcct:Object.keys(ACC).map(a=>({k:a,c:total("spent",{...base,acct:a})})).filter(x=>A==="all"||x.k===A),byPay:group("spent","pay"),
    bal,balAll:sum(bal.filter(b=>A==="all"||b.a===A),b=>b.c),un:{n:un.length,cards:un.filter(t=>!t.sib).length,out:sum(un.filter(t=>t.dir==="out"),t=>t.c)},
    moved:A==="all"?null:{in:sum(own.filter(t=>t.dir==="in"),t=>t.c),out:sum(own.filter(t=>t.dir==="out"),t=>t.c)},pass:sum(ps.filter(t=>t.dir==="out"),t=>t.c),
    missing:MISSING.filter(x=>x.m>=from.slice(0,7)&&x.m<=lastM&&(A==="all"||A===x.acct))};
}
const periodName = () => { const [f,t]=range(); return st.mode==="month"?mFull(st.month):st.mode==="year"?st.year:`${dF(f)} to ${dFy(t)}`; };
const prevName = M => !M.prev?"":st.mode==="month"?mName(M.prev.from.slice(0,7),1):"the period before";
/** Change in words, with an arrow: never colour alone. */
function delta(M,k) { if (!M.prev) return {t:"No earlier period to compare yet",a:"",d:0}; const d=M.h[k]-M.prev[k]; return d===0?{t:`Same as ${prevName(M)}`,a:"",d}:{d,a:d>0?"\u2191":"\u2193",t:`${S(Math.abs(d))} ${d>0?"more":"less"} than ${prevName(M)}`}; }

/* ------------------------------------------------------------ marks: tooltip text and click-through */
const Q=[]; const q=(title,f)=>`data-q="${Q.push({title,f})-1}"`;
const tip=(...l)=>`data-tip="${esc(l.join("~"))}"`;
const catQ=(M,c)=>q(`${cn(c)}, ${periodName()}`,c==="inv"?{...M.base,k:"inv"}:{...M.base,k:"spent",cat:c});
const svg=(w,h,b,label)=>`<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(label)}">${b}</svg>`;
function nice(max,n=4) { if (max<=0) return [0,1]; const raw=max/n,p=10**Math.floor(Math.log10(raw)),s=[1,2,2.5,5,10].find(x=>x*p>=raw)*p; const o=[]; for (let v=0;v<max+s*.999;v+=s) o.push(v); return o; }
const every=(w,n,px)=>Math.max(1,Math.ceil(px/(w/n)));
const emptyChart=t=>`<p class="empty">${t}</p>`;
/** Line chart. series: {v:[], color, sw, dash, area, dots, step, name} */
function lines({w,h,series,labels,tips,qs,fmt=short,label,pad={},ticks,yticks=4,max,min=0,xt,labelPx=40}) {
  const L=pad.l??44,R=pad.r??14,T=pad.t??12,B=pad.b??26,n=labels.length,ty=ticks||nice(max??Math.max(...series.flatMap(s=>s.v.filter(x=>x!=null))),yticks),mx=ty.at(-1);
  const x=i=>L+(n>1?i*(w-L-R)/(n-1):(w-L-R)/2), y=v=>T+(1-(v-min)/(mx-min))*(h-T-B); let o="";
  ty.forEach(v=>o+=`<line class="grid" x1="${L}" x2="${w-R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L-8}" y="${y(v)+4}" text-anchor="end">${fmt(v)}</text>`);
  if (xt) { const e2=every(w-L-R,xt.length,labelPx); xt.forEach((z,j)=>{ if (j%e2===0) o+=`<text class="ax" x="${x(z.i)}" y="${h-6}">${z.t}</text>`; }); }
  const ev=every(w-L-R,n,labelPx); if (!xt) labels.forEach((t,i)=>{ if ((n-1-i)%ev===0) o+=`<text class="ax" x="${x(i)}" y="${h-6}" text-anchor="${i===n-1&&R<16?"end":i===0&&n>1?"start":"middle"}">${t}</text>`; });
  let hit=""; const bw=n>1?(w-L-R)/(n-1):w-L-R; labels.forEach((_,i)=>{ const a=Math.max(L,x(i)-bw/2),b=Math.min(w-R,x(i)+bw/2); hit+=`<g class="hit" ${tips?tip(...tips[i]):""} ${qs?qs[i]:""}><rect x="${a}" y="${T}" width="${Math.max(1,b-a)}" height="${h-T-B}"/><line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${h-B}"/></g>`; });
  series.forEach(s=>{ let d="",lx=0,k=0; s.v.forEach((v,i)=>{ if (v==null) return; d+=(k++?(s.step?`H${x(i)}V`:`L${x(i)},`):`M${x(i)},`)+y(v); lx=i; });
    if (s.area) o+=`<path d="${d}V${y(min)}H${x(0)}Z" fill="${s.color}" opacity="${s.area}"/>`;
    o+=`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.sw||2}" stroke-linejoin="round" stroke-linecap="round" ${s.dash?`stroke-dasharray="${s.dash}"`:""}/>`;
    if (s.dots) s.v.forEach((v,i)=>{ if (v!=null) o+=`<circle cx="${x(i)}" cy="${y(v)}" r="${s.dots}" fill="${s.hollow?"var(--card)":s.color}" stroke="${s.hollow?s.color:"var(--card)"}" stroke-width="${s.hollow||2}"/>`; });
    else o+=`<circle cx="${x(lx)}" cy="${y(s.v[lx])}" r="4.5" fill="${s.color}" stroke="var(--card)" stroke-width="2"/>`; });
  return svg(w,h,o+hit,label);
}
/** Columns. groups: {label,v:[{v,color}],tip,q}. mode group | mirror. */
function columns({w,h,groups,mode="group",fmt=short,label,r=3,bw=22,pad={},cap,yticks=4,max}) {
  const L=pad.l??44,R=pad.r??6,T=pad.t??16,B=pad.b??26,n=groups.length,cw=(w-L-R)/n; let o="";
  const up=nice(max??Math.max(...groups.flatMap(g=>mode==="mirror"?[g.v[0].v,g.v[1].v]:g.v.map(z=>z.v))),mode==="mirror"?2:yticks),mx=up.at(-1);
  const zero=mode==="mirror"?T+(h-T-B)/2:h-B, H=mode==="mirror"?(h-T-B)/2:h-T-B, y=v=>zero-v/mx*H;
  (mode==="mirror"?[...up.slice(1).map(v=>-v),...up]:up).forEach(v=>o+=`<line class="${v?"grid":"base"}" x1="${L}" x2="${w-R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L-8}" y="${y(v)+4}" text-anchor="end">${fmt(Math.abs(v))}</text>`);
  const ev=every(w-L-R,n,34);
  groups.forEach((g,i)=>{ const cx=L+cw*(i+.5), k=mode==="mirror"?1:g.v.length, b=Math.min(bw,Math.max(3,(cw*.72-(k-1)*2)/k)); let s="";
    g.v.forEach((z,j)=>{ const hh=Math.abs(z.v)/mx*H; if (hh<.5) return; const x0=mode==="mirror"?cx-b/2:cx-(k*b+(k-1)*2)/2+j*(b+2), rr=Math.min(r,b/2,hh), dn=mode==="mirror"&&j===1;
      s+=dn?`<path d="M${x0},${zero+1}h${b}v${hh-rr}q0,${rr} ${-rr},${rr}h${-(b-2*rr)}q${-rr},0 ${-rr},${-rr}Z" fill="${z.color}" ${z.o?`opacity="${z.o}"`:""}/>`:`<path d="M${x0},${zero}v${-(hh-rr)}q0,${-rr} ${rr},${-rr}h${b-2*rr}q${rr},0 ${rr},${rr}v${hh-rr}Z" fill="${z.color}" ${z.o?`opacity="${z.o}"`:""}/>`; });
    if (cap&&cap(g,i)) s+=`<text class="lb" x="${cx}" y="${y(Math.max(...g.v.map(z=>z.v)))-6}" text-anchor="middle">${cap(g,i)}</text>`;
    if ((n-1-i)%ev===0) s+=`<text class="ax" x="${cx}" y="${h-6}" text-anchor="middle">${g.label}</text>`;
    o+=`<g class="hit" ${g.tip?tip(...g.tip):""} ${g.q||""}><rect x="${L+cw*i}" y="${T-10}" width="${cw}" height="${h-T-B+10}"/>${s}</g>`; });
  return svg(w,h,o,label);
}
/** One month as a calendar. style dot: area = amount. style tile: shade = amount. */
function calendar(w,M,{style,showAmt}) {
  const m=M.lastM,n=dim(m),off=dow(m+"-01"),rows=Math.ceil((n+off)/7),g=style==="dot"?0:4,cw=(w-g*6)/7,ch=Math.min(cw,style==="dot"?58:54),T=22; let o="";
  const mx=Math.max(1,...Array.from({length:n},(_,i)=>M.daily[m+"-"+p2(i+1)]?.c||0));
  DOW.forEach((d,i)=>o+=`<text class="ax" x="${i*(cw+g)+cw/2}" y="12" text-anchor="middle">${d}</text>`);
  for (let i=0;i<n;i++) { const d=m+"-"+p2(i+1),v=M.daily[d]?.c||0,c=(i+off)%7,r=Math.floor((i+off)/7),x=c*(cw+g),y=T+r*(ch+g),cx=x+cw/2,cy=y+ch/2;
    const a=tip(`${DOW[dow(d)]} ${dF(d)}`,`Spent: ${S(v)}`,`Transactions: ${M.daily[d]?.n||0}`)+" "+q(`Spent on ${dFy(d)}`,{acct:st.acct,from:d,to:d,k:"spent"});
    if (style==="dot") { const R=Math.sqrt(v/mx)*(ch/2-2); o+=`<g class="hit" ${a}><rect x="${x}" y="${y}" width="${cw}" height="${ch}"/>${v?`<circle cx="${cx}" cy="${cy}" r="${Math.max(2,R)}" fill="var(--accent)" opacity=".34"/>`:""}<text class="day" x="${cx}" y="${cy+4}" text-anchor="middle">${i+1}</text></g>`; }
    else { const lv=v?Math.min(4,1+Math.floor(v/mx*3.999)):0; o+=`<g class="cell" ${a}><rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="10" fill="var(--h${lv})"/><text class="day l${lv}" x="${x+9}" y="${y+17}">${i+1}</text>${showAmt&&v&&cw>54?`<text class="amt l${lv}" x="${x+cw-8}" y="${y+ch-9}" text-anchor="end">${short(v)}</text>`:""}</g>`; } }
  return svg(w,T+rows*(ch+g),o,`Daily spending in ${mFull(m)}`);
}
/** Every day of the year so far, one column per week. */
function yearStrip(w,M) {
  const ms=M.months.map(x=>x.m); const s=ms[0]+"-01",e=M.lastM+"-"+p2(dim(M.lastM)),off=dow(s),n=Math.round((Date.parse(e)-Date.parse(s))/864e5)+1,wk=Math.ceil((n+off)/7),L=32,g=3; let o="";
  const narrow=w<560, show=narrow?Math.min(wk,20):wk, skip=wk-show, c=Math.min(22,(w-L)/show-g), vals=Object.values(M.daily).map(x=>x.c).sort((a,b)=>a-b),cut=[.4,.65,.85].map(p=>vals[Math.floor(vals.length*p)]);
  ["Mon","Wed","Fri","Sun"].forEach((d,i)=>o+=`<text class="ax" x="0" y="${20+(i*2)*(c+g)+c/2+4}">${d}</text>`); let lm="",lx=-99;
  for (let i=0;i<n;i++) { const d=addD(s,i),W=Math.floor((i+off)/7)-skip; if (W<0) continue; const x=L+W*(c+g),y=20+((i+off)%7)*(c+g),v=M.daily[d]?.c||0,lv=v?1+cut.filter(z=>v>z).length:0;
    if (d.slice(0,7)!==lm&&(+d.slice(8)===1)) { lm=d.slice(0,7); if (x-lx>30&&x+26<w) { o+=`<text class="ax" x="${x}" y="12">${mName(lm)}</text>`; lx=x; } }
    o+=`<rect class="cell ${d>=M.from&&d<=M.to?"in":"outp"}" x="${x}" y="${y}" width="${c}" height="${c}" rx="2" fill="var(--h${lv})" ${tip(`${DOW[dow(d)]} ${dFy(d)}`,`Spent: ${S(v)}`,`Transactions: ${M.daily[d]?.n||0}`)} ${q(`Spent on ${dFy(d)}`,{acct:st.acct,from:d,to:d,k:"spent"})}/>`; }
  return svg(w,20+7*(c+g),o,"Daily spending, one square per day");
}
function flowData(M) {
  const src=M.inc.filter(x=>x.c>0).map(x=>({k:x.k,c:x.c})),dst=M.cats.filter(x=>x.c>0).map(x=>({k:x.k,c:x.c})); if (M.h.inv>0) dst.push({k:"inv",c:M.h.inv});
  const d=M.h.in-sum(dst,x=>x.c); if (d>0) dst.push({k:"kept",c:d}); if (d<0) src.push({k:"bal",c:-d}); return {src,dst,tot:sum(dst,x=>x.c)};
}
const flowQ=(M,k,side)=>k==="kept"||k==="bal"?"":side==="src"?q(`${cn(k)}, money in, ${periodName()}`,{...M.base,k:"in",cat:k}):catQ(M,k);
function sankey(w,M,{h=440,nodeW=10,gap=12,op=.34,r=2}) {
  const F=flowData(M); if (!F.tot) return emptyChart("Nothing moved in this period.");
  const nar=w<560,lab=nar?128:190,T=nar?34:26,xs=[nar?0:150,nar?Math.round(w*.34):Math.round((w-lab)*.5),w-lab-nodeW]; if (nar) h=Math.max(h,F.dst.length*46+60);
  const g=()=>nar?28:Math.max(gap,18),gs=36,k=(h-T-12-(F.dst.length-1)*g())/F.tot; let o="",lb="",y=T;
  const D=F.dst.map(d=>{const n={...d,y,h:Math.max(1.5,d.c*k)};y+=n.h+g();return n;}),sH=F.tot*k; y=T+(h-T-12-sH)/2-((F.src.length-1)*gs)/2; const Sx=F.src.map(d=>{const n={...d,y,h:Math.max(1.5,d.c*k)};y+=n.h+gs;return n;});
  const my=T+(h-T-12-sH)/2,rib=(x0,y0,h0,x1,y1,h1,c,a)=>{const m=(x0+x1)/2;return `<path class="rib" d="M${x0},${y0}C${m},${y0} ${m},${y1} ${x1},${y1}V${y1+h1}C${m},${y1+h1} ${m},${y0+h0} ${x0},${y0+h0}Z" fill="${c}" opacity="${op}" ${a}/>`;};
  let a=my; Sx.forEach(s=>{const at=tip(cn(s.k),`Amount: ${S(s.c)}`,`Share: ${pct(s.c,F.tot)}%`)+" "+flowQ(M,s.k,"src");o+=rib(xs[0]+nodeW,s.y,s.h,xs[1],a,s.c*k,col(s.k),at);a+=s.c*k;lb+=`<rect x="${xs[0]}" y="${s.y}" width="${nodeW}" height="${s.h}" rx="${r}" fill="${col(s.k)}"/>`+(nar?`<text class="lb halo" x="${xs[0]}" y="${s.y-6}">${cn(s.k)==="Interest & Cashback"?"Interest":cn(s.k)==="Taken from balance"?"From balance":cn(s.k)}</text>`:`<text class="lb" x="${xs[0]-8}" y="${s.y+s.h/2-1}" text-anchor="end">${esc(cn(s.k))}</text><text class="ax" x="${xs[0]-8}" y="${s.y+s.h/2+13}" text-anchor="end">${num(s.c)}</text>`);});
  a=my; D.forEach(d=>{const at=tip(cn(d.k),`Amount: ${S(d.c)}`,`Share: ${pct(d.c,F.tot)}%`)+" "+flowQ(M,d.k,"dst");o+=rib(xs[1]+nodeW,a,d.c*k,xs[2],d.y,d.h,col(d.k),at);a+=d.c*k;const mid=d.y+d.h/2;
    lb+=`<rect x="${xs[2]}" y="${d.y}" width="${nodeW}" height="${d.h}" rx="${r}" fill="${col(d.k)}"/>`+(nar?`<text class="lb" x="${xs[2]+nodeW+6}" y="${mid-1}">${esc(cn(d.k).replace("Subscriptions","Subs").replace(" in the bank","").replace(" yet",""))}</text><text class="ax" x="${xs[2]+nodeW+6}" y="${mid+12}">${num(d.c)}</text>`:`<text class="lb" x="${xs[2]+nodeW+8}" y="${mid+4}">${esc(cn(d.k).replace("Subscriptions","Subs"))}</text><text class="ax" x="${w}" y="${mid+4}" text-anchor="end">${num(d.c)}</text>`);});
  lb+=`<rect x="${xs[1]}" y="${my}" width="${nodeW}" height="${sH}" rx="${r}" fill="var(--ink)"/><text class="lb" x="${xs[1]+nodeW/2}" y="${nar?13:my-10}" text-anchor="middle">${num(F.tot)}</text>`;
  return svg(w,h,o+lb,"Where the money came from and where it went");
}
const segBar=(items)=>{const t=sum(items,x=>x.c)||1;return `<div class="seg">${items.filter(x=>x.c>0).map(x=>`<button style="flex:${x.c} 1 0;background:${x.color}" ${tip(x.name,`Amount: ${num(x.c)}`,`Share: ${pct(x.c,t)}%`)} ${x.q} aria-label="${esc(x.name)} ${S(x.c)}"></button>`).join("")}</div><ul class="seglist">${items.map(x=>`<li ${x.q}><i style="background:${x.color}"></i><span>${esc(x.name)}</span><b>${num(x.c)}</b><em>${pct(x.c,t)}%</em></li>`).join("")}</ul>`;};
const acctItems=M=>M.byAcct.map((x,i)=>({name:ACC[x.k],c:x.c,color:`var(--s${x.k==="ocbc"?1:2})`,q:q(`Spent from ${ACC[x.k]}, ${periodName()}`,{...M.base,acct:x.k,k:"spent"})}));
const PAYS=["Debit card","NETS QR","NETS","PayNow","GIRO","ATM","System"];
const payItems=M=>M.byPay.map(x=>({name:x.k==="System"?"Bank fee":x.k,c:x.c,color:`var(--p${PAYS.indexOf(x.k)+1})`,q:q(`Paid by ${x.k}, ${periodName()}`,{...M.base,k:"spent",pay:x.k})}));
const runTips=M=>Array.from({length:Math.max(M.cur.length,M.last.length)},(_,i)=>[`Day ${i+1}`,...(M.cur[i]!=null?[`${mName(M.lastM,1)}: ${S(M.cur[i])}`]:[]),...(M.last[i]!=null?[`${mName(M.prevM,1)}: ${S(M.last[i])}`]:[])]);
const runQ=M=>runTips(M).map((_,i)=>i<M.cur.length?q(`Spent up to ${i+1} ${mName(M.lastM,1)}`,{acct:st.acct,k:"spent",from:M.lastM+"-01",to:M.lastM+"-"+p2(i+1)}):"");
const isMiss=m=>MISSING.some(x=>x.m===m&&(st.acct==="all"||st.acct===x.acct)), missTip=m=>isMiss(m)?["DBS statement: missing"]:[], mLab=m=>mName(m)+(isMiss(m)?"*":"");
const missNote=M=>M.months.some(x=>isMiss(x.m))?`<p class="fn">* DBS has no statement for April, so that month is incomplete.</p>`:"";
const trendVals=M=>M.months.map(x=>st.trend==="all"?x.spent:x.cat[st.trend]||0);
const trendTips=M=>M.months.map((x,i)=>{const v=trendVals(M),d=i?v[i]-v[i-1]:null;return [mFull(x.m),`${st.trend==="all"?"Spent":cn(st.trend)}: ${S(v[i])}`,...(d!=null?[`Change: ${d>0?"+":""}${S(d)}`]:[]),...missTip(x.m)];});
const trendQ=M=>M.months.map(x=>q(`${st.trend==="all"?"Spent":cn(st.trend)}, ${mFull(x.m)}`,{...x.f,k:"spent",...(st.trend==="all"?{}:{cat:st.trend})}));
const trendPick=()=>`<label class="pick"><span class="vh">Show in trend</span><select data-set="trend" id="trend"><option value="all">Total spent</option>${SPEND.filter(c=>c!=="inv").map(c=>`<option value="${c}" ${st.trend===c?"selected":""}>${esc(cn(c))}</option>`).join("")}</select></label>`;

/* ------------------------------------------------------------ shared controls */
const themeBtn=()=>`<button class="theme" id="themeb" data-do="theme" aria-label="Switch to ${st.theme==="dark"?"light":"dark"} mode">${st.theme==="dark"?"Light":"Dark"}</button>`;
const navBtns=()=>[["dash","Dashboard"],["review","Review"],["invest","Investments"]].map(([k,n])=>`<button id="nav-${k}" data-do="go" data-v="${k}" ${st.screen===k?'aria-current="page"':""}>${n}${k==="review"&&left()?`<b class="cnt">${left()}</b>`:""}</button>`).join("");
const left=()=>LOADED?CARDS.filter(t=>!t.rev).length:0;
const acctBtns=()=>`<div class="segc accts" role="group" aria-label="Account">${[["all","All accounts"],["ocbc","OCBC"],["dbs","DBS"]].map(([k,n])=>`<button id="ac-${k}" data-do="acct" data-v="${k}" aria-pressed="${st.acct===k}">${n}</button>`).join("")}</div>`;
const modeBtns=()=>`<div class="segc modes" role="group" aria-label="Period type">${[["month","Month"],["range","Range"],["year","Year"]].map(([k,n])=>`<button id="pm-${k}" data-do="mode" data-v="${k}" aria-pressed="${st.mode===k}">${n}</button>`).join("")}</div>`;
function periodPick() { const i=MONTHS.indexOf(st.month);
  if (st.mode==="month") return `<div class="per"><button id="pprev" data-do="step" data-v="-1" ${i?"":"disabled"} aria-label="Previous month">\u2039</button><select id="pmonth" data-set="month" aria-label="Month">${MONTHS.map(m=>`<option value="${m}" ${m===st.month?"selected":""}>${mFull(m)}</option>`).join("")}</select><button id="pnext" data-do="step" data-v="1" ${i<MONTHS.length-1?"":"disabled"} aria-label="Next month">\u203a</button></div>`;
  if (st.mode==="year") return `<div class="per"><select id="pyear" data-set="year" aria-label="Year"><option ${st.year==="2026"?"selected":""}>2026</option><option ${st.year==="2025"?"selected":""}>2025</option></select></div>`;
  return `<div class="per rng"><input id="pfrom" type="date" data-set="from" aria-label="From" value="${st.from}" min="2025-11-01" max="${MONTHS.at(-1)+"-"+p2(dim(MONTHS.at(-1)))}"><span>to</span><input id="pto" type="date" data-set="to" aria-label="To" value="${st.to}" min="2025-11-01" max="${MONTHS.at(-1)+"-"+p2(dim(MONTHS.at(-1)))}"></div>`; }
const notices=M=>[...(M.un.n?[`<p class="note unrev"><b>${M.un.n} transactions are not reviewed yet</b> (${S(M.un.out)} out). They count in the totals, without a category. <button class="link" data-do="resume">Finish ${left()} cards</button></p>`]:[]),
  ...M.missing.map(x=>`<p class="note"><b>${ACC[x.acct]} has no statement for ${mFull(x.m)}.</b> ${(b=>b.asOf.slice(0,7)<M.lastM?`The balance shown is from ${dFy(b.asOf)}.`:"Numbers for that month are incomplete.")(M.bal.find(b=>b.a===x.acct))}</p>`),
  ...(M.moved?[`<p class="note"><b>Moved between my accounts:</b> ${S(M.moved.in)} in, ${S(M.moved.out)} out. Not counted as spending or income.</p>`]:[]),
  ...(M.pass&&!M.moved?[`<p class="note"><b>Left out:</b> ${S(M.pass)} that only passed through you, and transfers between your own accounts.</p>`]:[])].join("");

/* ------------------------------------------------------------ investments helpers */
const tcol=t=>`var(--t-${t.toLowerCase()})`;
const tblx=(cap,heads,rows,foot,num0=1)=>`<div class="tw" tabindex="0" role="region" aria-label="${cap}"><table><thead><tr>${heads.map((h,i)=>`<th ${h[1]?'class="n"':""}>${h[0]}</th>`).join("")}</tr></thead>${foot?`<tbody class="tot"><tr>${foot.map((c,i)=>`<td ${heads[i][1]?'class="n"':""}>${c}</td>`).join("")}</tr></tbody>`:""}<tbody>${rows.map(r=>`<tr>${r.map((c,i)=>`<td ${heads[i][1]?'class="n"':""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${heads.length>6?'<p class="swipe">Swipe the table to see all columns.</p>':""}`;
const tk=t=>`<span class="tk"><i style="background:${tcol(t)}"></i>${t}</span>`;
const ITABS={trades:"Trades",deposits:"Deposits",rebates:"Rebates",fx:"Currency conversions",divs:"Dividends"};
const IUNIT={trades:"USD",deposits:"SGD",rebates:"USD",fx:"SGD to USD",divs:"USD"};
const iq=(k,m,t)=>`data-iq="${k}~${m||""}~${esc(t)}"`;
function invTable(k,m) { const T=INV.T, rev=a=>[...a].filter(x=>!m||x.date.startsWith(m)||x.t===m).reverse(), tbl=(c,h,rows,f)=>tblx(c,h,rows,m?null:f);
  if (k==="trades") return tbl("Trades",[["Date"],["Ticker"],["Side"],["Shares",1],["Amount",1],["Commission",1],["Platform",1],["Settlement",1],["GST",1],["Total fees",1],["Total cost",1]],rev(INV.trades).map(t=>[dFy(t.date),tk(t.t),"Buy",t.sh,num(t.amt),num(t.comm),num(t.plat),num(t.set),num(t.gst),num(t.fees),num(t.total)]),["Total","","",sum(INV.trades,t=>t.sh),...["amt","comm","plat","set","gst","fees","total"].map(f=>num(sum(INV.trades,t=>t[f])))]);
  if (k==="deposits") return tbl("Deposits",[["Date"],["Amount (SGD)",1],["Bank transfer"]],rev(INV.deposits).map(d=>[dFy(d.date),num(d.c),TX.includes(d.tx)?`<span class="ok">\u2713 ${ACC[d.tx.acct]}, ${dF(d.tx.date)}</span>`:`<span class="warn">! No match. DBS has no April statement</span>`]),["Total",num(T.dep),`${INV.deposits.filter(d=>TX.includes(d.tx)).length} of ${INV.deposits.length} matched`]);
  if (k==="rebates") return tbl("Rebates",[["Date"],["Type"],["Amount (USD)",1],["For trade"]],rev(INV.rebates).map(r=>[dFy(r.date),r.type,num(r.c),r.t?tk(r.t):`<span class="sug">Maybe ${tk(r.sug)} <button class="link" data-do="mock">Choose</button></span>`]),["Total","",num(T.reb),""]);
  if (k==="fx") return tbl("Currency conversions",[["Date"],["SGD out",1],["USD in",1],["Rate (SGD per USD)",1]],rev(INV.fx).map(f=>[dFy(f.date),num(f.sgd),num(f.usd),f.rate]),["Total",num(T.sgdOut),num(T.usdIn),"average "+(T.sgdOut/T.usdIn).toFixed(4)]);
  return tbl("Dividends",[["Date"],["Ticker"],["Gross (USD)",1],["Tax withheld (USD)",1],["Net (USD)",1]],rev(INV.divs).map(d=>[dFy(d.date),tk(d.t),num(d.g),num(d.tax),num(d.net)]),["Total","",num(sum(INV.divs,d=>d.g)),num(sum(INV.divs,d=>d.tax)),num(T.div)]); }
const tickTable=()=>tblx("Per ticker",[["Ticker"],["Shares",1],["Avg price",1],["Invested",1],["Fees",1],["Dividends",1],["Buys",1],["% of portfolio",1]],INV.tick.map(t=>[tk(t.t)+`<small>${t.name}</small>`,t.sh,num(t.avg),num(t.amt),num(t.fees),num(t.div),t.buys,t.pct]),["Total",sum(INV.tick,t=>t.sh),"",num(INV.T.invested),num(INV.T.fees),num(INV.T.div),INV.trades.length,"100.0"]);
const addBtn=k=>`<button class="add" data-do="mock">Add ${{trades:"a trade",deposits:"a deposit",rebates:"a rebate",fx:"a conversion",divs:"a dividend"}[k]}</button>`;
const SUMS=()=>{const T=INV.T;return [["Total deposited","S$",T.dep],["SGD converted to USD","S$",T.sgdOut,`${U(T.usdIn)} received`],["SGD cash left","S$",T.sgdLeft],["Total rebates","US$",T.reb],["Total fees paid","US$",T.fees],["Net fees after rebates","US$",T.net,T.net<0?"Rebates were higher than fees":"Fees were higher than rebates"],["Total dividends","US$",T.div,"after tax withheld"]];};

/** The five investment charts; each option passes its own marks. */
function invCharts(o) { const c1="var(--s1)",c2="var(--s2)";
  return { iover:w=>{ const s="2026-02-01",n=Math.round((Date.parse(INV.upto)-Date.parse(s))/864e5)+1,v=[],tp=[]; let j=0,run=0; for (let i=0;i<n;i++) { const d=addD(s,i); const b=[]; while (INV.over[j]&&INV.over[j].date===d) { run=INV.over[j].v; b.push(`Bought ${INV.over[j].t}: ${U(INV.over[j].add)}`); j++; } v.push(run); tp.push([dFy(d),`Invested so far: ${U(run)}`,...b]); }
      return lines({w,h:o.h||240,series:[{v,color:"var(--c-inv)",step:o.step??true,area:o.area??.1,sw:o.sw}],labels:v,xt:INV.months.map(x=>({i:Math.round((Date.parse(x.m+"-01")-Date.parse(s))/864e5),t:mName(x.m)})),tips:tp,qs:tp.map((_,i)=>iq("trades",addD(s,i).slice(0,7),"Trades in "+mFull(addD(s,i).slice(0,7)))),label:"Total invested over time in US dollars"}); },
    idep:w=>columns({w,h:o.h2||200,r:o.r,bw:o.bw,groups:INV.months.map(x=>({label:mName(x.m),v:[{v:x.dep,color:c1}],tip:[mFull(x.m),`Deposited: ${S(x.dep)}`],q:iq("deposits",x.m,"Deposits in "+mFull(x.m))})),label:"Deposits per month in Singapore dollars",cap:(g)=>w>420&&o.caps?short(g.v[0].v):""}),
    ifees:w=>columns({w,h:o.h2||200,r:o.r,bw:o.bw,yticks:3,fmt:v=>(v/100).toFixed(0),groups:INV.months.map(x=>({label:mName(x.m),v:[{v:x.fees,color:c1},{v:x.reb,color:c2}],tip:[mFull(x.m),`Fees: ${U(x.fees)}`,`Rebates: ${U(x.reb)}`,`Fees less rebates: ${U(x.fees-x.reb)}`],q:iq("trades,rebates",x.m,"Fees and rebates in "+mFull(x.m))})),label:"Fees and rebates per month in US dollars"}),
    ifx:w=>lines({w,h:o.h2||200,min:1.27,ticks:[1.27,1.28,1.29,1.30,1.31],fmt:v=>v.toFixed(2),pad:{l:40,r:18},labelPx:52,series:[{v:INV.fx.map(f=>+f.rate),color:c1,dots:o.dots||4,sw:o.sw,hollow:o.hollow}],labels:INV.fx.map(f=>dF(f.date)),tips:INV.fx.map(f=>[dFy(f.date),`Rate: ${f.rate} SGD per USD`,`SGD out: ${num(f.sgd)}`,`USD in: ${num(f.usd)}`]),qs:INV.fx.map(f=>iq("fx",f.date,"Conversion on "+dFy(f.date))),label:"SGD per USD at each conversion"}) }; }
const splitItems=()=>INV.tick.map(t=>({name:t.t,c:t.amt,color:tcol(t.t),q:iq("trades",t.t,"Trades in "+t.t)}));

/* ------------------------------------------------------------ review */
const PEOPLE=["Arun Dev","Aunt Wai Han","Hakim Noor","Mei Tan","Sofia Reyes"],TAGS=["JB trip","Birthday","Work lunch","Exam week","Date night"];
const R={i:0,d:null,hist:[],msg:""};
const card=()=>CARDS[R.i];
function answer(t) { R.d={who:t.person?t.m:"",note:"",tags:[],split:null,find:"",link:{},...t.ans}; }
function draft() { const t=card(); if (!t) return; R.d=t.rev?{cat:t.cat,treat:t.treat,who:t.who||"",note:t.note||"",tags:[...(t.tags||[])],split:t.split?t.split.map(x=>({cat:x.cat,v:(x.c/100).toFixed(2)})):null,link:{},find:""}:{cat:t.sug||null,treat:t.sugT||"normal",who:t.person?t.m:"",note:"",tags:[],split:null,link:{},find:""}; R.err=""; R.new=null; }
const cents=v=>{const m=/^\s*(\d+)(?:\.(\d{0,2}))?\s*$/.exec(v||"");return m?+m[1]*100+ +((m[2]||"").padEnd(2,"0")):NaN;};
const splitLeft=()=>card().c-sum(R.d.split,p=>cents(p.v)||0);
const linkSum=()=>sum(Object.values(R.d.link));
const keyMap=()=>card().dir==="in"?INCOME:SPEND;
const swatch=c=>`<i class="sw" style="background:${col(c)}"></i>`;
/* New categories: the key never moves an existing one. Letters used by commands are left out. */
const EXTRA=[];
const freeCol=()=>{ const u=EXTRA.map(c=>CATS[c][3]); return [1,2,3,4,5,6,7,8].find(i=>!u.includes(`var(--x${i})`))||1+EXTRA.length%8; };
const initials=n=>{ const w=n.trim().split(/\s+/), N=n.toUpperCase().replace(/\s/g,""), used=EXTRA.map(c=>CATS[c][2]); return [w.length>1?(w[0][0]+w[1][0]).toUpperCase():N.slice(0,2),...[...N.slice(2)].map(l=>N[0]+l)].find(x=>!used.includes(x))||N.slice(0,2); };
function addCat(n,dir,x) { const used=Object.values(CATS).map(c=>c[1]), k=[...n.toUpperCase().replace(/[^A-Z]/g,""),..."DEGHJLOQRVYZ"].find(l=>!used.includes(l)&&!"ABKMNPSTUW".includes(l))||"", c="new"+EXTRA.length; CATS[c]=[n,k,initials(n),`var(--x${x})`]; EXTRA.push(c); const L=dir==="in"?INCOME:SPEND; L.splice(L.length-1,0,c); return c; }
const rowCat=t=>!t.rev?"unrev":t.cat||"bal";
const RV={
  cats:(code)=>keyMap().map(c=>`<button class="cat" id="cat-${c}" data-rv="cat" data-v="${c}" aria-pressed="${R.d.cat===c&&!R.d.split}" style="--cc:${col(c)}"><kbd>${CATS[c][1]}</kbd>${ic(c)}<span>${esc(cn(c))}</span></button>`).join("")+`<button class="cat add2" id="cat-new" data-rv="newcat"><kbd>A</kbd><span class="ic plus" aria-hidden="true">+</span><span>New category</span></button>`,
  who:()=>`<label class="fld"><span>Who with or for <kbd>W</kbd></span><input id="rv-who" list="dl-who" value="${esc(R.d.who)}" placeholder="Optional" autocomplete="off"><datalist id="dl-who">${PEOPLE.map(p=>`<option>${p}</option>`).join("")}</datalist></label>`,
  note:()=>`<label class="fld"><span>Note <kbd>N</kbd></span><input id="rv-note" value="${esc(R.d.note)}" placeholder="Optional" autocomplete="off"></label>`,
  tags:()=>`<div class="fld"><label for="rv-tag"><span>Tags <kbd>T</kbd></span></label><div class="tags">${R.d.tags.map((t,i)=>`<button class="tag" data-rv="untag" data-v="${i}" aria-label="Remove tag ${esc(t)}">${esc(t)} \u00d7</button>`).join("")}<input id="rv-tag" list="dl-tag" placeholder="${R.d.tags.length?"Add another":"Optional, e.g. JB trip"}" autocomplete="off"><datalist id="dl-tag">${TAGS.map(p=>`<option>${p}</option>`).join("")}</datalist></div></div>`,
  treat:()=>[["pass","Pass-through","P"],...(card().dir==="in"?[["payback","Payback","B"]]:[]),["own","Own transfer","M"]].map(([k,n,x])=>`<button class="tr" id="tr-${k}" data-rv="treat" data-v="${k}" aria-pressed="${R.d.treat===k}"><kbd>${x}</kbd>${n}</button>`).join("")+(card().dir==="out"?`<button class="tr" id="tr-split" data-rv="split" aria-pressed="${!!R.d.split}"><kbd>S</kbd>Split</button>`:""),
  extra:()=>{ const t=card(); if (R.d.split) { const l=splitLeft(); return `<div class="panel splitp"><h3>Split ${S(t.c)}</h3>${R.d.split.map((p,i)=>`<div class="sprow"><select data-sp="${i}" id="sp-c${i}" aria-label="Category of part ${i+1}"><option value="">Pick a category</option>${SPEND.filter(c=>c!=="inv").map(c=>`<option value="${c}" ${p.cat===c?"selected":""}>${esc(cn(c))}</option>`).join("")}</select><input data-spv="${i}" id="sp-v${i}" inputmode="decimal" aria-label="Amount of part ${i+1}" value="${esc(p.v)}">${R.d.split.length>2?`<button data-rv="unpart" data-v="${i}" aria-label="Remove part ${i+1}">\u00d7</button>`:""}</div>`).join("")}<p class="spfoot"><button class="link" data-rv="part">Add a part</button><b id="spleft" class="${l?"warn":"ok"}">${l?`${S(l)} ${l<0?"too much":"left to place"}`:"\u2713 Adds up exactly"}</b></p></div>`; }
    if (R.d.treat==="payback") { const L=linkSum(), list=TX.filter(x=>counts(x)==="spent"&&x.date<=t.date&&x.date>="2026-08-01"&&val(x)>800&&x.m.toLowerCase().includes(R.d.find.toLowerCase())).reverse().slice(0,5);
      return `<div class="panel paybackp"><h3>Which expense does this repay?</h3><input id="rv-find" class="find" placeholder="Search recent expenses" value="${esc(R.d.find)}" autocomplete="off">${list.map(x=>`<button class="prow" data-rv="link" data-v="${x.id}" aria-pressed="${!!R.d.link[x.id]}"><span>${esc(x.m)}<small>${dF(x.date)}, ${catOf(x)?esc(cn(catOf(x))):""}</small></span><b>${num(val(x))}</b>${R.d.link[x.id]?`<em>\u2212${num(R.d.link[x.id])}</em>`:""}</button>`).join("")||"<p>No expense matches.</p>"}<p class="spfoot"><b class="${L===t.c?"ok":"warn"}">${L===t.c?"\u2713 Fully linked":`${S(t.c-L)} not linked yet`}</b></p></div>`; }
    if (R.d.treat==="pass"||R.d.treat==="own") return `<div class="panel"><p>${R.d.treat==="pass"?"This money only passes through you, so it counts as neither spending nor income.":"A transfer between your own accounts counts as neither spending nor income."} No category needed.</p></div>`; return ""; },
  ready:()=>{ const d=R.d; if (d.split) return d.split.every(p=>p.cat&&cents(p.v)>0)&&splitLeft()===0; return !!d.cat||d.treat!=="normal"; },
  acts:()=>`<button class="act" data-rv="back" id="rv-back" ${R.i?"":"disabled"}><kbd>\u2190</kbd>Back</button><button class="act" data-rv="skip" id="rv-skip" ${card().rev?"disabled":""}><kbd>K</kbd>Skip to Miscellaneous</button><button class="act" data-rv="undo" id="rv-undo" ${R.hist.length?"":"disabled"}><kbd>U</kbd>Undo</button><button class="save" data-rv="save" id="rv-save" ${RV.ready()?"":"aria-disabled=true"}>${R.i===CARDS.length-1?"Save and finish":"Save and next"}<kbd>Enter</kbd></button>`,
  msg:()=>`<p class="rvmsg" role="status">${R.err?`<b class="warn">! ${R.err}</b>`:R.msg}</p>`,
  facts:()=>{const t=card();return [["Date",`${DOW[dow(t.date)]} ${dFy(t.date)}`],["Account",ACC[t.acct]],["Payment",t.pay],[t.person?"Person":"Merchant",t.m],...(t.fx?[["Original currency",t.fx]]:[])];},
  done:()=>{const a=TX.filter(t=>t.date.startsWith("2026-10")&&t.auto).reverse();const all=TX.filter(t=>t.date.startsWith("2026-10"));return `<div class="done"><h1>All ${CARDS.length} cards are done</h1><p>The app filed ${a.length} of ${all.length} transactions for you (${pct(a.length,all.length)}%). Check the reasons below.</p><div class="tw"><table><thead><tr><th>Merchant</th><th class="n">Amount</th><th>Why</th></tr></thead><tbody>${a.slice(0,14).map(t=>`<tr><td>${esc(t.m)}</td><td class="n">${t.dir==="in"?"+":"\u2212"}${num(t.c)}</td><td>${esc(t.reason)}</td></tr>`).join("")}</tbody></table></div><p><button class="save" data-do="go" data-v="dash">Open the dashboard</button> <button class="act" data-rv="undo"><kbd>U</kbd>Undo last card</button></p></div>`;}
};
function rv(a,v,quiet) {
  const t=card(), d=R.d; R.err="";
  if (a==="undo") { const h=R.hist.pop(); if (!h) return; h.set.forEach(([x,o])=>{Object.keys(x).forEach(k=>{if(!(k in o))delete x[k];});Object.assign(x,o);}); CARDS=h.cards; R.i=CARDS.indexOf(h.set[0][0]); R.msg=`Undone: ${esc(card().m)} is back.`; draft(); R.dir=-1; return paint(); }
  if (!t) return;
  if (a==="cat") { if (d.split) d.split=null; d.treat="normal"; d.cat=v; }
  if (a==="treat") { d.treat=d.treat===v?"normal":v; if (d.treat!=="normal") { d.split=null; d.cat=null; } }
  if (a==="split") { d.split=d.split?null:[{cat:d.cat==="inv"?"":d.cat||"",v:(t.c/100).toFixed(2)},{cat:"",v:"0.00"}]; d.treat="normal"; }
  if (a==="part") d.split.push({cat:"",v:(Math.max(0,splitLeft())/100).toFixed(2)});
  if (a==="unpart") d.split.splice(+v,1);
  if (a==="untag") d.tags.splice(+v,1);
  if (a==="link") { const x=TX.find(z=>z.id===+v); if (d.link[v]) delete d.link[v]; else { const m=Math.min(val(x),t.c-linkSum()); if (m>0) d.link[v]=m; } }
  if (a==="back"&&R.i) { R.dir=-1; R.i--; R.msg=""; draft(); }
  if (a==="newcat") R.new={name:"",x:freeCol()};
  if (a==="ncancel") R.new=null;
  if (a==="nccol") R.new.x=v;
  if (a==="ncreate") { const n=R.new.name.trim(), old=keyMap().find(c=>cn(c).toLowerCase()===n.toLowerCase()); if (!n) R.err="Type a name first."; else { const c=old||addCat(n,t.dir,R.new.x); R.new=null; d.split=null; d.treat="normal"; d.cat=c; R.msg=old?`You already have ${esc(cn(c))}, so that is selected.`:`${esc(cn(c))} is ready and selected. Its key is ${CATS[c][1]||"not set"}.`; } }
  if (a==="skip"&&!t.rev) { // files this one card only and teaches nothing: rows that would have followed it get cards of their own
    R.dir=1; const c=t.dir==="in"?"miscin":"misc", set=[[t,{...t}]], cards=[...CARDS], more=t.pair?(t.pair.rev?[]:[t.pair]):t.person?[]:TX.filter(x=>x!==t&&!x.rev&&x.m===t.m&&x.dir===t.dir&&!CARDS.includes(x));
    Object.assign(t,{rev:true,cat:c,treat:"normal",skipped:true,reason:"You skipped this, so it went to Miscellaneous"});
    more.forEach(x=>{set.push([x,{...x}]);x.sib=0;x.why=t.pair?"You skipped the other half of this move, so the app asks about this half too.":`You skipped the last one from ${x.m}, so the app asks again.`;}); CARDS.splice(R.i+1,0,...more);
    R.hist.push({set,cards}); R.msg=`${esc(t.m)} went to Miscellaneous. Press U to bring it back.`; R.i++; draft(); }
  if (a==="save") { R.dir=1;
    const tg=document.getElementById("rv-tag"); if (tg&&tg.value.trim()) d.tags.push(tg.value.trim());
    if (!RV.ready()) { R.err=d.split?"The parts need a category each and must add up to the full amount.":"Pick a category first."; return paintFlow(); }
    const set=[[t,{...t}]], cards=[...CARDS], sibs=t.pair?(d.treat==="own"?[t.pair]:[]):t.person||t.ask?[]:TX.filter(x=>x!==t&&!x.rev&&x.m===t.m&&x.dir===t.dir);
    Object.assign(t,{rev:true,cat:d.split?d.split[0].cat:d.cat,treat:d.cat==="inv"?"inv":d.treat,who:d.who,note:d.note,tags:d.tags,split:d.split?d.split.map(p=>({cat:p.cat,c:cents(p.v)})):null,reason:"Filed by you"});
    if (!d.split&&(d.treat==="normal"||t.pair)) sibs.forEach(x=>{set.push([x,{...x}]);Object.assign(x,{rev:true,auto:true,cat:t.cat,treat:t.treat,reason:t.pair?"The other half of a move you confirmed":`You filed ${t.m} as ${cn(t.cat)} just now`});CARDS=CARDS.filter(c=>c!==x);});
    else if (sibs.length&&!t.pair) { sibs.forEach(x=>{set.push([x,{...x}]);x.sib=0;x.why="You filed the last one in a way that applies only once, so the app asks again.";}); CARDS.splice(R.i+1,0,...sibs.filter(x=>!CARDS.includes(x))); }
    for (const k in d.link) { const x=TX.find(z=>z.id===+k); set.push([x,{...x}]); x.pb+=d.link[k]; }
    R.hist.push({set,cards}); const what=d.split?`split in ${d.split.length}`:d.treat==="payback"?"Payback":d.treat==="pass"?"Pass-through":d.treat==="own"?"Own transfer":cn(d.cat);
    R.msg=`${esc(t.m)}: ${esc(what)}.`+(t.pair&&sibs.length?" The matching deposit is done too.":sibs.length&&!d.split&&d.treat==="normal"?` ${sibs.length} more from this upload filed the same way.`:""); R.i++; draft();
  }
  if ((a==="save"||a==="skip")&&!left()) R.i=CARDS.length; // nothing waits any more: on to the summary
  if (quiet) return; if (a==="save"||a==="undo"||a==="skip") paint(); else paintFlow();
}

/* ------------------------------------------------------------ app shell */
const App={}; const $=s=>document.querySelector(s);
function drawCharts(force) { document.querySelectorAll("[data-chart]").forEach(el=>{ const w=Math.floor(el.clientWidth); if (!w||(!force&&el._w===w)) return; el._w=w; el.innerHTML=App.charts[el.dataset.chart](w,App.M,el); }); }
function paint() { const a=document.activeElement?.id, ss=document.activeElement?.selectionStart; App.M=metrics(); Q.length=0; if (App.pre) App.pre(App.M);
  document.documentElement.dataset.theme=st.theme; document.documentElement.dataset.screen=st.screen; 
  $("#app").innerHTML=App.view(App.M); drawCharts(true); if (a) { const e=document.getElementById(a); if (e) { e.focus({preventScroll:true}); try { if (ss!=null) e.setSelectionRange(ss,ss); } catch {} } } if (App.post) App.post(App.M); if ($("#flow").open) paintFlow(); }
function txList(title,f) { const rows=sel(f).slice().reverse(), v=t=>f.cat?sum(parts(t).filter(p=>p.cat===f.cat),p=>p.c):f.k?val(t):t.c;
  return `<header><h2>${esc(title)}</h2><p>${rows.length} transaction${rows.length===1?"":"s"}${f.k?`, <b>${S(sum(rows,v))}</b>`:""}</p></header><ul class="txs">${rows.slice(0,60).map(t=>`<li>${ic(rowCat(t))}<span class="m"><button class="open" data-do="tx" data-v="${t.id}">${esc(t.m)}</button><small>${dF(t.date)}, ${ACC[t.acct]}${t.rev?t.cat?", "+esc(cn(t.cat)):"":", not reviewed"}${t.pb?`, payback \u2212${num(t.pb)}`:""}</small></span><b>${t.dir==="in"?"+":"\u2212"}${num(v(t))}</b></li>`).join("")||'<li class="none">Nothing in this period.</li>'}${rows.length>60?`<li class="none">and ${rows.length-60} more</li>`:""}</ul>`; }
function openTx(i) { const {title,f}=Q[i]; if (App.dock&&App.dock(title,f)) return; const d=$("#drawer"); d.innerHTML=`<button class="x" data-do="close" aria-label="Close">\u00d7</button>`+txList(title,f); d.showModal(); }
function openInv(v) { const [k,m,t]=v.split("~"),d=$("#drawer"); d.innerHTML=`<button class="x" data-do="close" aria-label="Close">\u00d7</button><header><h2>${esc(t)}</h2></header>`+k.split(",").map(z=>`<h3 class="dh">${ITABS[z]} (${IUNIT[z]})</h3>${invTable(z,m)}`).join(""); d.showModal(); }
function toast(t) { const e=$("#toast"); e.textContent=t; e.classList.add("on"); clearTimeout(toast.t); toast.t=setTimeout(()=>e.classList.remove("on"),2600); }
function go(s) { st.screen=s; paint(); scrollTo(0,0); }
document.addEventListener("click",e=>{
  const b=e.target.closest("[data-do],[data-rv],[data-q],[data-iq]"); if (e.target.id==="drawer") return $("#drawer").close(); if (!b) return;
  if (e.detail&&(b.dataset.do||b.dataset.rv)) b.blur(); // after a mouse click, Enter belongs to the card again
  if (b.dataset.rv) return rv(b.dataset.rv,b.dataset.v); if (b.dataset.q) return openTx(+b.dataset.q); if (b.dataset.iq) return openInv(b.dataset.iq);
  const v=b.dataset.v; if (App.act?.(b.dataset.do,v,b)) return; ({go:()=>go(v),theme:()=>{st.theme=st.theme==="dark"?"light":"dark";paint();},acct:()=>{st.acct=v;paint();},mode:()=>{st.mode=v;paint();},step:()=>{st.month=MONTHS[MONTHS.indexOf(st.month)+ +v];paint();},
    tab:()=>{st.tab=v;paint();},itab:()=>{st.itab=v;paint();},trend:()=>{st.trend=v;paint();},close:()=>$("#drawer").close(),mock:()=>toast("In the real app this opens an edit row. This is a mockup.")})[b.dataset.do]?.(); });
document.addEventListener("change",e=>{ const t=e.target; if (t.dataset.set) { if (!t.value) return; st[t.dataset.set]=t.value; if (st.from>st.to) [st.from,st.to]=[st.to,st.from]; paint(); }
  if (t.dataset.sp) { R.d.split[+t.dataset.sp].cat=t.value; paintFlow(); } App.change?.(t); });
document.addEventListener("input",e=>{ const t=e.target; App.input?.(t); if (!R.d) return; if (t.id==="nc-name") { R.new.name=t.value; R.err=""; return paintFlow(); } if (t.id==="rv-who") R.d.who=t.value; if (t.id==="rv-note") R.d.note=t.value; if (t.id==="rv-find") { R.d.find=t.value; paintFlow(); }
  if (t.dataset.spv) { const i=+t.dataset.spv; R.d.split[i].v=t.value; if (R.d.split.length===2&&i===0&&!isNaN(cents(t.value))) { const r=card().c-cents(t.value); if (r>=0) { R.d.split[1].v=(r/100).toFixed(2); $("#sp-v1").value=R.d.split[1].v; } }
    const l=splitLeft(),s=$("#spleft"); s.className=l?"warn":"ok"; s.textContent=l?`${S(l)} ${l<0?"too much":"left to place"}`:"\u2713 Adds up exactly"; const b=$("#rv-save"); if (RV.ready()) b.removeAttribute("aria-disabled"); else b.setAttribute("aria-disabled","true"); } });
document.addEventListener("keydown",e=>{
  if (e.target.matches?.("[data-q]:not(button)")&&e.key==="Enter") return openTx(+e.target.dataset.q);
  if (!$("#flow").open||!["cards","summary"].includes(F.step)||e.metaKey||e.ctrlKey||e.altKey||$("#drawer").open) return; const inp=e.target.matches("input,select,textarea"), k=e.key;
  if (R.new) { if (k==="Escape") { e.preventDefault(); return rv("ncancel"); } if (k==="Enter"&&!e.target.matches("button")) { e.preventDefault(); return rv("ncreate"); } return; }
  if (inp) { if (k==="Escape") { e.preventDefault(); return e.target.blur(); } if (k==="Enter") { e.preventDefault(); if (e.target.id==="rv-tag"&&e.target.value.trim()) { R.d.tags.push(e.target.value.trim()); e.target.value=""; return paintFlow(); } e.target.blur(); return rv("save"); } return; }
  const u=k.toUpperCase(); if (u==="U") return rv("undo"); if (!card()) return;
  if (k==="Enter") { if (e.target.closest?.("[data-do]")&&e.target.matches(":focus-visible")) return; e.preventDefault(); return rv("save"); } if (k==="ArrowLeft") return rv("back"); if (u==="K") return rv("skip"); if (u==="A") { e.preventDefault(); return rv("newcat"); }
  const f={W:"rv-who",N:"rv-note",T:"rv-tag"}[u]; if (f) { e.preventDefault(); return document.getElementById(f).focus(); }
  if (u==="S"&&card().dir==="out") { rv("split"); return; } if (u==="P") return rv("treat","pass"); if (u==="M") return rv("treat","own"); if (u==="B"&&card().dir==="in") return rv("treat","payback");
  const c=keyMap().find(c=>CATS[c][1]===u); if (c) rv("cat",c); });
const showTip=(el,x,y)=>{ const T=$("#tip"),[h,...r]=el.dataset.tip.split("~"); T.innerHTML=`<b>${esc(h)}</b>${r.map(l=>{const i=l.indexOf(": ");return `<div><span>${esc(l.slice(0,i))}</span><em>${esc(l.slice(i+2))}</em></div>`;}).join("")}`; T.classList.add("on"); const b=T.getBoundingClientRect(); T.style.left=Math.max(8,Math.min(innerWidth-b.width-8,x+14))+"px"; T.style.top=(y+b.height+22>innerHeight?y-b.height-12:y+16)+"px"; };
document.addEventListener("pointermove",e=>{ const el=e.target.closest?.("[data-tip]"); if (el&&!el.closest("dialog")) showTip(el,e.clientX,e.clientY); else $("#tip").classList.remove("on"); });
document.addEventListener("focusin",e=>{ const el=e.target.closest?.("[data-tip]"); if (el&&el.matches(":focus-visible")) { const b=el.getBoundingClientRect(); showTip(el,b.left+b.width/2,b.bottom); } });
document.addEventListener("scroll",()=>$("#tip").classList.remove("on"),{passive:true});
App.start=o=>{ Object.assign(App,o); st.theme=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"; const h=location.hash.slice(1).split("-"); if (App.pages.includes(h[0])) st.screen=h[0]; if (h[1]) st.theme=h[1]; paint(); new ResizeObserver(()=>drawCharts(false)).observe($("#app")); };
