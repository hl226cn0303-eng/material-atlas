import {getVision,modelState} from '../lib/vision.mjs';
const timer=setInterval(()=>console.log(JSON.stringify(modelState)),10000);
try{await getVision();console.log('MODEL_READY');}catch(e){console.error(e.message);process.exitCode=1;}finally{clearInterval(timer);}
