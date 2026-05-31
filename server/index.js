const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);

// Yahan humne Chrome ka security block (CORS) hamesha ke liye hata diya hai
const io = new Server(server, {
    cors: {
        origin: "*", 
        methods: ["GET", "POST"]
    }
});

io.on('connection', (socket) => {
    console.log('🔥 New user connected:', socket.id);
    
    socket.on('join-room', (roomId) => {
        socket.join(roomId);
        console.log(`👤 User ${socket.id} ne room [${roomId}] join kiya`);
        socket.to(roomId).emit('user-connected', socket.id);
    });

    socket.on('signal', (data) => {
        socket.to(data.roomId).emit('signal', data);
    });

    socket.on('disconnect', () => {
        console.log('❌ User disconnected:', socket.id);
    });
});

server.listen(5000, () => {
    console.log('🚀 YOUR SIGNALING SERVER IS READY!');
    console.log('👉 Running on port: 5000');
});