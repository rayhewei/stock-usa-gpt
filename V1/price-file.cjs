'use strict'
function priceFile(symbol){
 if(!/^[A-Z]+(?:[.-][A-Z]+)*$/.test(symbol))throw Error('Invalid stock symbol')
 return (/^(CON|PRN|AUX|NUL)(?:\.|$)/.test(symbol)?'_':'')+symbol+'.csv'
}
module.exports={priceFile}
