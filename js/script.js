const $ = (selector) => document.querySelector(selector);
const typingForm = $("#typing-form"), typingInput = $("#typing-input"), chatContainer = $("#chat-list");
const historyList = $("#history-list"), welcome = $("#welcome");
const STORAGE_KEY = "nex-ai-conversations-v1", PROFILE_KEY = "nex-ai-profile-v1", THEME_KEY = "nex-ai-theme-v1";
const MAX_HISTORY = 100, API_ENDPOINT = "/api/chat", DEFAULT_AVATAR = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#b9a5ff"/><stop offset="1" stop-color="#6275d8"/></linearGradient></defs><rect width="80" height="80" rx="40" fill="url(#g)"/><circle cx="40" cy="31" r="14" fill="#fff" opacity=".92"/><path d="M13 75c2-17 12-26 27-26s25 9 27 26" fill="#fff" opacity=".92"/></svg>');
let conversations = loadConversations(), activeId = conversations[0]?.id || null;
let profileImage = loadProfile(), isGenerating = false, activeController = null;
function makeId(){return "chat-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7)}
function loadConversations(){
  try{
    const data=JSON.parse(localStorage.getItem(STORAGE_KEY)||"null");
    if(Array.isArray(data)) return data.filter(c=>c&&typeof c.id==="string"&&Array.isArray(c.messages)).slice(0,MAX_HISTORY);
    // Migrate the earlier single-chat history into the new conversation library.
    const old=JSON.parse(localStorage.getItem("gemini-chat-messages-v2")||"[]");
    if(Array.isArray(old)&&old.length){const migrated=[{id:makeId(),title:titleFrom(old[0]?.text||"Previous conversation"),updatedAt:Date.now(),messages:old}];localStorage.setItem(STORAGE_KEY,JSON.stringify(migrated));return migrated}
    return [];
  }catch{return []}
}
function loadProfile(){try{return localStorage.getItem(PROFILE_KEY)||""}catch{return ""}}
function saveAll(){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(conversations.slice(0,MAX_HISTORY)))}catch{showNotice("Storage is full. Remove older chats or use a smaller profile photo.")}}
function currentConversation(){return conversations.find(c=>c.id===activeId)||null}
function titleFrom(text){const clean=String(text||"New conversation").replace(/\s+/g," ").trim();return clean.length>34?clean.slice(0,34)+"…":clean||"New conversation"}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]))}
function renderMarkdown(source){
  const blocks=[];let text=escapeHtml(source).replace(/\r\n?/g,"\n");
  text=text.replace(/```([\w-]*)\n?([\s\S]*?)```/g,(_,lang,code)=>"@@CODE"+(blocks.push('<pre><code class="language-'+(lang||"text")+'">'+code.replace(/\n$/,"")+'</code></pre>')-1)+"@@");
  text=text.replace(/^### (.+)$/gm,"<h3>$1</h3>").replace(/^## (.+)$/gm,"<h2>$1</h2>").replace(/^# (.+)$/gm,"<h1>$1</h1>").replace(/^&gt; (.+)$/gm,"<blockquote>$1</blockquote>").replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/\*(.+?)\*/g,"<em>$1</em>").replace(/`([^`]+)`/g,"<code>$1</code>").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  text=text.split(/\n{2,}/).map(part=>{const p=part.trim();if(!p)return "";if(/^@@CODE\d+@@$/.test(p))return p;if(/^<(h[1-3]|blockquote)>/.test(p))return p;if(/^([*-] .+(\n|$))+/.test(p))return "<ul>"+p.split("\n").filter(Boolean).map(line=>"<li>"+line.replace(/^[*-] /,"")+"</li>").join("")+"</ul>";if(/^\d+\. .+/.test(p))return "<ol>"+p.split("\n").map(line=>"<li>"+line.replace(/^\d+\. /,"")+"</li>").join("")+"</ol>";return "<p>"+p.replace(/\n/g,"<br>")+"</p>"}).join("");
  return text.replace(/@@CODE(\d+)@@/g,(_,i)=>blocks[Number(i)]);
}
function avatarForUser(){return profileImage||DEFAULT_AVATAR}
function renderHistory(){
  historyList.replaceChildren();
  if(!conversations.length){const empty=document.createElement("p");empty.className="history-empty";empty.textContent="Your conversations will show up here. Start a new chat to begin.";historyList.append(empty);return}
  [...conversations].sort((a,b)=>b.updatedAt-a.updatedAt).forEach(conversation=>{
    const item=document.createElement("div");item.className="history-item"+(conversation.id===activeId?" active":"");
    const symbol=document.createElement("span");symbol.className="material-symbols-rounded history-symbol";symbol.textContent="chat_bubble_outline";
    const title=document.createElement("button");title.className="history-title";title.type="button";title.textContent=conversation.title||"New conversation";title.addEventListener("click",()=>selectConversation(conversation.id));
    const del=document.createElement("button");del.className="history-delete";del.type="button";del.title="Delete conversation";del.setAttribute("aria-label","Delete "+(conversation.title||"conversation"));del.innerHTML='<span class="material-symbols-rounded">close</span>';del.addEventListener("click",()=>deleteConversation(conversation.id));
    item.append(symbol,title,del);historyList.append(item);
  });
}
function renderMessage(message,index){
  const item=document.createElement("article");item.className="message "+(message.role==="user"?"outgoing":"incoming");
  const avatar=document.createElement("img");avatar.className="avatar"+(message.role==="model"?" ai-avatar":"");avatar.src=message.role==="user"?avatarForUser():"images/gemini.svg";avatar.alt=message.role==="user"?"Your profile photo":"Nex AI";
  const body=document.createElement("div");body.className="message-body";
  const role=document.createElement("div");role.className="message-role";role.textContent=message.role==="user"?"You":"Nex AI";
  const text=document.createElement("div");text.className="message-text";if(message.role==="model")text.innerHTML=renderMarkdown(message.text);else text.textContent=message.text;
  body.append(role,text);item.append(avatar,body);
  if(message.role==="model"){const actions=document.createElement("div");actions.className="message-actions";const copy=document.createElement("button");copy.type="button";copy.innerHTML='<span class="material-symbols-rounded">content_copy</span>';copy.title="Copy response";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(message.text);copy.innerHTML='<span class="material-symbols-rounded">check</span>'}catch{copy.textContent="Copy failed"}});actions.append(copy);body.append(actions)}
  item.dataset.index=String(index);return item;
}
function renderChat(){
  const conversation=currentConversation(),messages=conversation?.messages||[];
  welcome.hidden=messages.length>0;chatContainer.replaceChildren(...messages.map(renderMessage));
  $("#current-chat-name").textContent=conversation?.title||"New conversation";
  $("#delete-chat-button").disabled=!messages.length;$("#regenerate-button").disabled=isGenerating||!messages.some(m=>m.role==="user");
  chatContainer.scrollTop=chatContainer.scrollHeight;renderHistory();
}
function showNotice(message){const old=$(".request-error");old?.remove();const notice=document.createElement("p");notice.className="request-error";notice.textContent=message;chatContainer.append(notice)}
function setGenerating(value){isGenerating=value;typingInput.disabled=value;$("#send-message-button").disabled=value;$("#stop-generation-button").hidden=!value;$("#regenerate-button").disabled=value||!currentConversation()?.messages.some(m=>m.role==="user")}
function createConversation(){const conversation={id:makeId(),title:"New conversation",updatedAt:Date.now(),messages:[]};conversations.unshift(conversation);activeId=conversation.id;saveAll();renderChat();typingInput.focus();closeSidebar()}
function selectConversation(id){if(isGenerating)activeController?.abort();activeId=id;renderChat();closeSidebar()}
function deleteConversation(id){const conversation=conversations.find(c=>c.id===id);if(!conversation||!confirm('Delete "'+(conversation.title||"this conversation")+'"? This cannot be undone.'))return;if(id===activeId)activeController?.abort();conversations=conversations.filter(c=>c.id!==id);activeId=conversations[0]?.id||null;saveAll();renderChat()}
function clearCurrentChat(){const conversation=currentConversation();if(!conversation?.messages.length)return;if(!confirm("Clear all messages in this conversation?"))return;activeController?.abort();conversation.messages=[];conversation.title="New conversation";conversation.updatedAt=Date.now();saveAll();renderChat()}
function closeSidebar(){$("#sidebar").classList.remove("open")}
function appendLoading(){const node=document.createElement("article");node.className="message incoming";node.id="active-loading-message";const avatar=document.createElement("img");avatar.className="avatar ai-avatar";avatar.src="images/gemini.svg";avatar.alt="Nex AI";const body=document.createElement("div");body.className="message-body";body.innerHTML='<div class="message-role">Nex AI is thinking</div><div class="typing-indicator"><i></i><i></i><i></i></div>';node.append(avatar,body);chatContainer.append(node);chatContainer.scrollTop=chatContainer.scrollHeight}
async function requestResponse(){
 const conversation=currentConversation();if(!conversation)return;let errorText="",streamedText="";
 setGenerating(true);appendLoading();activeController=new AbortController();
 try{
  let history=conversation.messages.slice(-12);if(history[0]?.role==="model")history.shift();
  const response=await fetch(API_ENDPOINT,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({messages:history}),signal:activeController.signal});
  if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Request failed ("+response.status+"). Please try again.")}
  if(!response.body)throw new Error("This browser does not support streamed responses.");
  const loading=$("#active-loading-message"),body=loading.querySelector(".message-body"),role=body.querySelector(".message-role");role.textContent="Nex AI";
  const textNode=document.createElement("div");textNode.className="message-text";body.querySelector(".typing-indicator")?.remove();body.append(textNode);
  const reader=response.body.getReader(),decoder=new TextDecoder();
  while(true){const {value,done}=await reader.read();if(done)break;streamedText+=decoder.decode(value,{stream:true});textNode.textContent=streamedText;chatContainer.scrollTop=chatContainer.scrollHeight}
  streamedText+=decoder.decode();if(!streamedText.trim())throw new Error("Gemini returned an empty response. Please try again.");
  conversation.messages.push({role:"model",text:streamedText.trim()});conversation.updatedAt=Date.now();saveAll();
 }catch(error){if(error.name!=="AbortError")errorText=error.message||"Something went wrong. Please try again."}
 finally{ $("#active-loading-message")?.remove();activeController=null;setGenerating(false);renderChat();if(errorText)showNotice(errorText);typingInput.focus() }
}
function sendMessage(value){const text=value.trim();if(!text||isGenerating)return;if(!activeId){const c={id:makeId(),title:titleFrom(text),updatedAt:Date.now(),messages:[]};conversations.unshift(c);activeId=c.id}
 const conversation=currentConversation();if(conversation.messages.at(-1)?.role==="user")conversation.messages.pop();conversation.messages.push({role:"user",text});if(conversation.messages.length===1)conversation.title=titleFrom(text);conversation.updatedAt=Date.now();saveAll();typingForm.reset();typingInput.style.height="auto";renderChat();requestResponse()}
typingForm.addEventListener("submit",event=>{event.preventDefault();sendMessage(typingInput.value)});
typingInput.addEventListener("input",()=>{typingInput.style.height="auto";typingInput.style.height=Math.min(typingInput.scrollHeight,160)+"px"});
typingInput.addEventListener("keydown",event=>{if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();typingForm.requestSubmit()}});
document.querySelectorAll(".suggestion-card").forEach(button=>button.addEventListener("click",()=>sendMessage(button.dataset.prompt||"")));
$("#new-chat-button").addEventListener("click",createConversation);
$("#delete-chat-button").addEventListener("click",clearCurrentChat);
$("#clear-history-button").addEventListener("click",()=>{if(!conversations.length||!confirm("Delete every saved conversation? This cannot be undone."))return;activeController?.abort();conversations=[];activeId=null;saveAll();renderChat()});
$("#stop-generation-button").addEventListener("click",()=>activeController?.abort());
$("#regenerate-button").addEventListener("click",()=>{const c=currentConversation();if(isGenerating||!c?.messages.length)return;if(c.messages.at(-1)?.role==="model")c.messages.pop();if(c.messages.at(-1)?.role!=="user")return;saveAll();renderChat();requestResponse()});
$("#mobile-menu").addEventListener("click",()=>$("#sidebar").classList.add("open"));
$("#sidebar-close").addEventListener("click",closeSidebar);
$("#theme-toggle-button").addEventListener("click",()=>{const light=document.body.classList.toggle("light-mode");localStorage.setItem(THEME_KEY,light?"light":"dark");$("#theme-toggle-button").innerHTML='<span class="material-symbols-rounded">'+(light?"dark_mode":"light_mode")+'</span>'});
function refreshProfile(){const src=avatarForUser();$("#profile-avatar").src=src;$("#modal-avatar").src=src;document.querySelectorAll(".message.outgoing .avatar").forEach(img=>img.src=src)}
function openProfile(){refreshProfile();$("#profile-modal").hidden=false}
$("#profile-avatar-button").addEventListener("click",openProfile);$("#profile-settings-button").addEventListener("click",openProfile);
$("#profile-modal-close").addEventListener("click",()=>$("#profile-modal").hidden=true);
$("#profile-modal").addEventListener("click",event=>{if(event.target===$("#profile-modal"))$("#profile-modal").hidden=true});
$("#choose-avatar-button").addEventListener("click",()=>$("#avatar-upload").click());
$("#avatar-upload").addEventListener("change",event=>{
 const file=event.target.files?.[0];if(!file)return;
 if(!/^image\/(png|jpeg|webp)$/.test(file.type)){alert("Please choose a JPG, PNG or WebP image.");event.target.value="";return}
 if(file.size>5*1024*1024){alert("Please choose an image smaller than 5 MB.");event.target.value="";return}
 const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const canvas=document.createElement("canvas"),size=320;canvas.width=size;canvas.height=size;const ctx=canvas.getContext("2d");const scale=Math.max(size/img.width,size/img.height),w=img.width*scale,h=img.height*scale;ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);profileImage=canvas.toDataURL("image/jpeg",.82);try{localStorage.setItem(PROFILE_KEY,profileImage);refreshProfile();$("#profile-modal").hidden=true}catch{alert("This image could not be saved. Please choose a smaller image.");profileImage="";}};img.src=reader.result};reader.readAsDataURL(file);event.target.value="";
});
$("#remove-avatar-button").addEventListener("click",()=>{profileImage="";localStorage.removeItem(PROFILE_KEY);refreshProfile();$("#profile-modal").hidden=true});
const light=localStorage.getItem(THEME_KEY)==="light";document.body.classList.toggle("light-mode",light);$("#theme-toggle-button").innerHTML='<span class="material-symbols-rounded">'+(light?"dark_mode":"light_mode")+'</span>';
refreshProfile();if(!activeId&&conversations.length)activeId=conversations[0].id;renderChat();
