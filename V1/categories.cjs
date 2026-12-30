'use strict'
const config=Object.freeze({
 A:Object.freeze({h:5,t:.11,either:false}),
 B:Object.freeze({h:10,t:.15,either:false}),
 C:Object.freeze({h:5,t:.15,either:true}),
 C15:Object.freeze({h:15,t:.50,either:false,inclusive:true}),
 D:Object.freeze({h:15,t:.50,either:true,inclusive:true})
})
// Frozen three-output research models retain their input and output order.
const categories=Object.freeze(['A','B','C'])
const monitorCategories=Object.freeze(Object.keys(config))
// Existing C rows in ledgers, caches and signed receipts always mean X.
const categoryLabel=category=>category==='C'?'X':category==='C15'?'C':category
const fromLabel=label=>label==='X'?'C':label==='C'?'C15':label
function spec(category){
 if(category==='X')category='C'
 if(!Object.hasOwn(config,category))throw Error('Unknown category '+category)
 return config[category]
}
function hitChange(change,category){
 const {t,inclusive}=spec(category)
 return Number.isFinite(change)&&(inclusive?change>=t-Number.EPSILON:change>t+1e-10)
}
const targets=(close,category)=>{
 const {t}=spec(category)
 return {bullAbove:+(close*(1+t)).toFixed(8),bearBelow:+(close*(1-t)).toFixed(8)}
}
const isEither=(h,t)=>h===config.C.h&&t===config.C.t
module.exports={categories,monitorCategories,categoryLabel,fromLabel,spec,targets,isEither,hitChange}
