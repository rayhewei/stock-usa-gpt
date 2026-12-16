const iso=d=>d.toISOString().slice(0,10)
const shift=(day,n)=>iso(new Date(Date.parse(day)+86400000*n))
const holidays=new Set(['2018-12-05','2025-01-09'])
for(let y=2015;y<=2099;y++){
 const date=(m,d)=>new Date(Date.UTC(y,m-1,d))
 function fixed(m,d){let a=date(m,d),w=a.getUTCDay()
 if(m===1 && w===6)return
 holidays.add(shift(iso(a),w===6?-1:w===0?1:0))}
 function weekday(m,d,w){let a=date(m,d); holidays.add(shift(iso(a),(w-a.getUTCDay()+7)%7))}
 fixed(1,1);weekday(1,15,1);weekday(2,15,1);weekday(5,25,1)
 if(y>=2022)fixed(6,19)
 fixed(7,4);weekday(9,1,1);weekday(11,22,4);fixed(12,25)
 // Gregorian Easter for 1900-2099
 let a=y%19,b=(19*a+24)%30,c=(2*(y%4)+4*(y%7)+6*b+5)%7
 let correction=c===6&&(b===29||b===28&&a>10)?7:0
 holidays.add(iso(date(3,20+b+c-correction)))
}
function session(s){return ![0,6].includes(new Date(s).getUTCDay())&&!holidays.has(s)}
function next(s,h=1){while(h){s=shift(s,1);if(session(s))h--}return s}
function latest(){
 const obj=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]))
 let s=obj.year+'-'+obj.month+'-'+obj.day
 if(+obj.hour<16)s=shift(s,-1)
 while(!session(s))s=shift(s,-1)
 return s
}
module.exports={latest,next,session}
