const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
  transports: ['polling', 'websocket']
});


app.use(express.static(path.join(__dirname, 'public')));

// باسورد الأدمن السري (يمكنك تغييره كما تحب)
const ADMIN_SECRET = "amr1234";

// تخزين اللاعبين المتصلين والمحظورين
const players = {};
const bannedIPs = new Set();

io.on('connection', (socket) => {
  const clientIP = socket.handshake.address;
  if (bannedIPs.has(clientIP)) {
    socket.emit('kicked', 'تم حظرك من دخول اللعبة بواسطة الإدارة.');
    socket.disconnect();
    return;
  }

  // دخول لاعب جديد
  socket.on('joinGame', (userData) => {
    players[socket.id] = {
      id: socket.id,
      name: userData.name || `لاعب_${socket.id.substr(0, 4)}`,
      room: 'main_street',
      x: 400,
      y: 300,
      skin: userData.skin || '#f1c27d',
      shirt: userData.shirt || '#3b82f6',
      hair: userData.hair || '#1e293b',
      coins: 500,
      vip: 'none', // none, silver, gold, diamond
      muted: false,
      action: 'idle',
      ip: clientIP
    };

    socket.join('main_street');
    socket.emit('initPlayer', players[socket.id]);
    io.to('main_street').emit('roomPlayers', getRoomPlayers('main_street'));
  });

  // حركة اللاعب
  socket.on('move', (pos) => {
    const p = players[socket.id];
    if (!p) return;
    p.x = pos.x;
    p.y = pos.y;
    p.action = 'walk';
    socket.to(p.room).emit('playerMoved', { id: socket.id, x: p.x, y: p.y });
  });

  // حركات وتفاعلات (رقص، جلوس، تلويح)
  socket.on('action', (act) => {
    const p = players[socket.id];
    if (!p) return;
    p.action = act;
    io.to(p.room).emit('playerAction', { id: socket.id, action: act });
  });

  // تغيير الملابس
  socket.on('updateLook', (look) => {
    const p = players[socket.id];
    if (!p) return;
    p.skin = look.skin;
    p.shirt = look.shirt;
    p.hair = look.hair;
    io.to(p.room).emit('roomPlayers', getRoomPlayers(p.room));
  });

  // التنقل بين الغرف
  socket.on('changeRoom', (newRoom) => {
    const p = players[socket.id];
    if (!p) return;
    const oldRoom = p.room;
    socket.leave(oldRoom);
    io.to(oldRoom).emit('playerLeft', socket.id);

    p.room = newRoom;
    p.x = 400;
    p.y = 320;
    socket.join(newRoom);
    socket.emit('roomChanged', newRoom);
    io.to(newRoom).emit('roomPlayers', getRoomPlayers(newRoom));
  });

  // الدردشة وفقاعات الكلام
  socket.on('chat', (msg) => {
    const p = players[socket.id];
    if (!p || !msg.trim()) return;
    if (p.muted) {
      socket.emit('systemAlert', 'أنت مكتوم حالياً من الدردشة بقرار إداري.');
      return;
    }
    const cleanMsg = msg.substring(0, 80);
    io.to(p.room).emit('chatMessage', {
      id: socket.id,
      name: p.name,
      vip: p.vip,
      text: cleanMsg
    });
  });

  // --- أوامر لوحة تحكم الأدمن ---
  socket.on('adminAuth', (pass) => {
    if (pass === ADMIN_SECRET) {
      socket.isAdmin = true;
      socket.emit('adminSuccess', Object.values(players));
    } else {
      socket.emit('systemAlert', 'كلمة مرور الأدمن غير صحيحة!');
    }
  });

  socket.on('adminCommand', (cmd) => {
    if (!socket.isAdmin) return;
    const target = players[cmd.targetId];

    if (cmd.type === 'announce') {
      io.emit('globalAnnouncement', cmd.text);
    } else if (cmd.type === 'coins' && target) {
      target.coins += Number(cmd.amount || 500);
      io.to(target.id).emit('updateStats', target);
    } else if (cmd.type === 'vip' && target) {
      target.vip = cmd.vip;
      io.to(target.room).emit('roomPlayers', getRoomPlayers(target.room));
      io.to(target.id).emit('updateStats', target);
    } else if (cmd.type === 'mute' && target) {
      target.muted = !target.muted;
      io.to(target.id).emit('systemAlert', target.muted ? 'تم كتمك بواسطة الإدارة.' : 'تم فك الكتم عنك.');
    } else if (cmd.type === 'kick' && target) {
      io.to(target.id).emit('kicked', 'تم طردك من الغرفة بواسطة الأدمن.');
      io.sockets.sockets.get(target.id)?.disconnect();
    } else if (cmd.type === 'ban' && target) {
      bannedIPs.add(target.ip);
      io.to(target.id).emit('kicked', 'تم حظرك نهائياً بواسطة الأدمن.');
      io.sockets.sockets.get(target.id)?.disconnect();
    }
    socket.emit('adminRefresh', Object.values(players));
  });

  // خروج اللاعب
  socket.on('disconnect', () => {
    const p = players[socket.id];
    if (p) {
      io.to(p.room).emit('playerLeft', socket.id);
      delete players[socket.id];
    }
  });
});

function getRoomPlayers(roomName) {
  return Object.values(players).filter(p => p.room === roomName);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Sanalika Server running on port ${PORT}`));
