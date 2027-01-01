'use strict'
// A small, total expression language. Inputs are normalized scalars from a
// frozen row. No function lookup by property, dynamic evaluation or I/O.
const inputs=['trend','liquidity','volatility','consensus','disagreement','diversity','stress','gap','breadth']
const unary={flip:a=>1-a,square:a=>a*a,root:Math.sqrt}
const binary={min:Math.min,max:Math.max,avg:(a,b)=>(a+b)/2,product:(a,b)=>a*b,
 distance:(a,b)=>Math.abs(a-b),union:(a,b)=>1-(1-a)*(1-b)}
const guide='Invent a postfix expression using 3 to 17 space-separated tokens and at least two distinct inputs. Use only '+inputs.join(', ')+'. The gap input is absolute daily opening gap divided by 0.10 capped at 1, breadth is count of source votes divided by 8. Each input pushes a number. Unary operations flip (one minus), square, root act on the last number. Binary operations min, max, avg, product, distance (absolute difference), union (one minus product of complements) replace the last two numbers with one. End at one number. Example syntax: trend liquidity product disagreement flip avg. Missing inputs abstain. Return a plain string without punctuation.'
function compile(expr){
 if(typeof expr!=='string'||expr.length>230||!/^[a-z]+( [a-z]+)*$/.test(expr))throw Error('Invalid formula text')
 const code=expr.split(' '),used=new Set()
 let depth=0
 if(code.length>17)throw Error('Formula too long')
 for(const tok of code){
  if(inputs.includes(tok)){used.add(tok);depth++}
  else if(Object.hasOwn(unary,tok)&&depth>=1)continue
  else if(Object.hasOwn(binary,tok)&&depth>=2)depth--
  else throw Error('Invalid formula token or operands')
 }
 if(depth!==1||used.size<2)throw Error('Invalid formula shape')
 return read=>{
  const values=[]
  for(const tok of code){
   if(inputs.includes(tok)){
    const v=read(tok)
    if(!Number.isFinite(v)||v<0||v>1)return null
    values.push(v)
   }else if(Object.hasOwn(unary,tok))values.push(unary[tok](values.pop()))
   else{const b=values.pop();values.push(binary[tok](values.pop(),b))}
  }
  return values[0]
 }
}
module.exports={compile,guide,inputs}
