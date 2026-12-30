'use strict'
const config=Object.freeze({
 A:Object.freeze({h:5,t:.11,either:false}),
 B:Object.freeze({h:10,t:.15,either:false}),
 C:Object.freeze({h:5,t:.15,either:true})
})
const categories=Object.freeze(Object.keys(config))
// Keep the original key in evidence, snapshots and duplicate checks. Display
// the two-sided five-session category as X without adding a fourth study.
const categoryLabel=category=>category==='C'?'X':category
function spec(category){
 if(category==='X')category='C'
 if(!Object.hasOwn(config,category))throw Error('Unknown category '+category)
 return config[category]
}
const targets=(close,category)=>{
 const {t}=spec(category)
 return {bullAbove:+(close*(1+t)).toFixed(8),bearBelow:+(close*(1-t)).toFixed(8)}
}
const isEither=(h,t)=>h===config.C.h&&t===config.C.t
module.exports={categories,categoryLabel,spec,targets,isEither}
