import express from "express";
import http from "http";
import { WebSocketServer } from "ws";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  isAdminRequest, parseLiveUpdate, cleanRoom, cleanUser, cleanText, allowMessage
} from "./lib/security.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({limit:"16kb"}));

const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
if(!ADMIN_TOKEN){
  console.warn("ADMIN_TOKEN is not set: live-stream admin controls are disabled.");
}

const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_PATH = path.join(__dirname, "data", "courses.json");
const STATE_PATH = path.join(__dirname, "data", "live.json");

function readCourses(){
  const raw = fs.readFileSync(DATA_PATH, "utf-8");
  return JSON.parse(raw);
}

function readLive(){
  if(!fs.existsSync(STATE_PATH)){
    return { isLive:false, title:"", hlsUrl:"", embedUrl:"" };
  }
  try{
    return JSON.parse(fs.readFileSync(STATE_PATH, "utf-8"));
  }catch(e){
    return { isLive:false, title:"", hlsUrl:"", embedUrl:"" };
  }
}

function writeLive(state){
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), "utf-8");
}

app.get("/api/courses", (req,res)=>{
  res.json(readCourses());
});

app.get("/api/live/status", (req,res)=>{
  res.json(readLive());
});

app.post("/api/live/update", (req,res)=>{
  if(!ADMIN_TOKEN){
    return res.status(503).json({ok:false, error:"Admin controls are disabled: set ADMIN_TOKEN on the server"});
  }
  if(!isAdminRequest(req.get("authorization"), ADMIN_TOKEN)){
    return res.status(401).json({ok:false, error:"Invalid admin token"});
  }
  const parsed = parseLiveUpdate(req.body);
  if(parsed.error){
    return res.status(400).json({ok:false, error: parsed.error});
  }
  writeLive(parsed.value);
  // Broadcast to connected clients
  broadcast({type:"live_status", ...parsed.value});
  res.json({ok:true});
});

app.use(express.static(PUBLIC_DIR));

const server = http.createServer(app);

// --- WebSocket chat ---
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 16 * 1024 });

// In-memory message history per room (prototype)
const history = new Map(); // room -> [{user,text,ts,room}]
const MAX_PER_ROOM = 200;

function pushHistory(room, msg){
  const arr = history.get(room) || [];
  arr.push(msg);
  if(arr.length > MAX_PER_ROOM) arr.splice(0, arr.length - MAX_PER_ROOM);
  history.set(room, arr);
}

function broadcast(obj, room=null){
  const s = JSON.stringify(obj);
  for(const client of wss.clients){
    if(client.readyState !== 1) continue;
    if(room && client._room !== room) continue;
    client.send(s);
  }
}

wss.on("connection", (ws)=>{
  ws._room = null;
  ws._user = "Guest";
  ws._sent = []; // timestamps of recent messages, for rate limiting

  ws.on("message", (buf)=>{
    let msg;
    try{ msg = JSON.parse(buf.toString("utf-8")); }
    catch(e){ return; }
    if(!msg || typeof msg !== "object") return;

    if(msg.type === "join"){
      const room = cleanRoom(msg.room || "general");
      if(!room){
        ws.send(JSON.stringify({type:"error", error:"Invalid room name"}));
        return;
      }
      ws._room = room;
      ws._user = cleanUser(msg.user);
      const arr = history.get(ws._room) || [];
      ws.send(JSON.stringify({type:"history", room: ws._room, messages: arr}));
      // also send live status if in live room
      if(ws._room === "live"){
        ws.send(JSON.stringify({type:"live_status", ...readLive()}));
      }
      return;
    }

    if(msg.type === "message"){
      // Messages go only to the room this socket joined, under the name it joined with.
      if(!ws._room) return;
      const text = cleanText(msg.text);
      if(text === null) return;
      if(!allowMessage(ws._sent)){
        ws.send(JSON.stringify({type:"error", error:"You are sending messages too quickly"}));
        return;
      }
      const out = {
        type:"message",
        room: ws._room,
        user: ws._user,
        text,
        ts: Date.now()
      };
      pushHistory(ws._room, out);
      broadcast(out, ws._room);
      return;
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, ()=>{
  console.log(`Server running: http://localhost:${PORT}`);
});
