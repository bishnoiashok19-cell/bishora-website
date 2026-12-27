type AiEnv={OPENAI_API_KEY?:string;OPENAI_MODEL?:string;DB:D1Database};
type ChatTurn={direction:string;body:string};
const SAFE_FALLBACK="Aapka message clinic team ko mil gaya hai. Kripya staff ke reply ka intezar karein. Medical emergency mein chat ka intezar na karein.";
export async function generateClinicChatReply(env:AiEnv,tenantId:string,sessionId:string,userText:string):Promise<{text:string;automated:boolean}>{
 const safetyBoundary=/(emergency|urgent|chest pain|breathless|difficulty breathing|bleeding|unconscious|suicid|fever|pain|symptom|medicine|medication|tablet|dose|diagnos|treatment|prescription|दर्द|बुखार|खून|सांस|दवा|गोली|इलाज|लक्षण|आपातकाल)/i.test(userText);\n if(safetyBoundary)return{text:"Is tarah ke medical sawal ka jawab AI nahi de sakta. Kripya clinic ke doctor ya staff se seedha sampark karein. Emergency mein chat ka intezar na karein aur turant local emergency care lein.",automated:false};\n const key=env.OPENAI_API_KEY?.trim();if(!key)return{text:SAFE_FALLBACK,automated:false};
 const clinic=await env.DB.prepare("SELECT name,timezone FROM tenants WHERE id=? AND status='active'").bind(tenantId).first<{name:string;timezone:string}>();
 if(!clinic)return{text:SAFE_FALLBACK,automated:false};
 const [doctors,services,history]=await Promise.all([
  env.DB.prepare("SELECT name,specialty FROM doctors WHERE tenant_id=? AND active=1 ORDER BY name LIMIT 30").bind(tenantId).all<{name:string;specialty:string|null}>(),
  env.DB.prepare("SELECT name,duration_minutes AS duration,fee_minor AS fee,currency FROM services WHERE tenant_id=? AND active=1 ORDER BY name LIMIT 50").bind(tenantId).all<{name:string;duration:number;fee:number;currency:string}>(),
  env.DB.prepare("SELECT direction,body FROM clinic_chat_messages WHERE tenant_id=? AND session_id=? ORDER BY created_at DESC LIMIT 8").bind(tenantId,sessionId).all<ChatTurn>(),
 ]);
 const approvedInfo={clinic:clinic.name,timezone:clinic.timezone,doctors:doctors.results,services:services.results.map(s=>({...s,feeMajor:s.fee/100}))};
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  const response=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",signal:controller.signal,headers:{authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify({model:env.OPENAI_MODEL||"gpt-4o-mini",temperature:0.2,max_tokens:350,messages:[
   {role:"system",content:"You are the website enquiry assistant for "+clinic.name+". Answer only using this clinic-approved public information JSON: "+JSON.stringify(approvedInfo)+". If information is missing, say you do not have confirmed information and offer human staff handoff. Never invent prices, doctor availability, appointment bookings, cancellations, confirmations, policies or opening hours. You may explain listed services and doctors only. You are not a doctor: never diagnose, prescribe, interpret symptoms, triage emergencies or recommend treatment. For symptoms, medicines, emergencies, or medical advice, politely ask them to contact clinic staff/qualified clinician; for emergencies tell them not to wait for chat and seek local emergency care. Do not ask for medical records, passwords, payment details or sensitive identity data. Reply briefly in the user's language."},
   ...history.results.reverse().slice(0,-1).map(m=>({role:m.direction==="visitor"?"user":"assistant",content:m.body})),
   {role:"user",content:userText}
  ]})});
  if(!response.ok)return{text:SAFE_FALLBACK,automated:false};
  const data=await response.json() as {choices?:Array<{message?:{content?:string|null}}>};
  const answer=data.choices?.[0]?.message?.content?.trim();
  if(!answer||answer.length>1800)return{text:SAFE_FALLBACK,automated:false};
  return{text:answer,automated:true};
 }catch{return{text:SAFE_FALLBACK,automated:false}}finally{clearTimeout(timer)}
}
