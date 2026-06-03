// Connect to the local Node.js signaling server running on port 5000
const socket = io('https://lightning-p2p-backend.onrender.com');

let roomId = null;
let peerConnection = null;
let dataChannel = null;
let receiveBuffer = [];
let receivedSize = 0;
let incomingFileInfo = null;

// Configuration for WebRTC using public Google STUN servers
const rtcConfig = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

// DOM Elements
const createRoomBtn = document.getElementById('createRoomBtn');
const joinRoomBtn = document.getElementById('joinRoomBtn');
const roomInput = document.getElementById('roomInput');
const roomIdDisplay = document.getElementById('roomIdDisplay');
const currentRoomIdText = document.getElementById('currentRoomIdText');
const copyBtn = document.getElementById('copyBtn');
const fileInput = document.getElementById('fileInput');
const sendBtn = document.getElementById('sendBtn');
const statusText = document.getElementById('statusText');
const progressContainer = document.getElementById('progressContainer');
const progressBar = document.getElementById('progressBar');

// Generate a random 6-character Room ID
function generateRoomId() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// 1. SENDER: Create Room Button Logic
createRoomBtn.addEventListener('click', () => {
    const newId = generateRoomId();
    roomId = newId;
    
    // UI Update
    currentRoomIdText.innerText = roomId;
    roomIdDisplay.classList.remove('hidden');
    statusText.innerText = "Waiting for a peer to join your room...";
    
    // Tell server we created a room
    socket.emit('join-room', roomId);
});

// 2. RECEIVER: Join Room Button Logic (FIXED)
joinRoomBtn.addEventListener('click', () => {
    const inputId = roomInput.value.trim().toUpperCase();
    if (!inputId) {
        alert("Please enter a valid Room ID");
        return;
    }
    
    roomId = inputId;
    
    // UI Update (Receiver shouldn't show "Share this ID" box, just connection status)
    roomIdDisplay.classList.add('hidden'); 
    statusText.innerText = "Connecting to room: " + roomId + "...";
    
    // Tell server we are joining this specific room
    socket.emit('join-room', roomId);
});

// Copy Button
copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(roomId).then(() => {
        copyBtn.innerText = "Copied!";
        setTimeout(() => { copyBtn.innerText = "Copy ID"; }, 2000);
    });
});

// ----------------------------------------------------
// Signaling Server Communication (Socket.io)
// ----------------------------------------------------

socket.on('user-connected', async (peerId) => {
    statusText.innerText = "Peer connected! Establishing P2P link...";
    initiateWebRTC(true); // Sender side
});

socket.on('signal', async (data) => {
    if (!peerConnection) {
        initiateWebRTC(false); // Receiver side
    }

    try {
        if (data.signal.sdp) {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(data.signal.sdp));
            if (peerConnection.remoteDescription.type === 'offer') {
                const answer = await peerConnection.createAnswer();
                await peerConnection.setLocalDescription(answer);
                socket.emit('signal', { roomId: roomId, signal: { sdp: peerConnection.localDescription } });
            }
        } else if (data.signal.candidate) {
            await peerConnection.addIceCandidate(new RTCIceCandidate(data.signal.candidate));
        }
    } catch (err) {
        console.error("Signaling error!!", err);
    }
});

// ----------------------------------------------------
// WebRTC Data Transfer Logic
// ----------------------------------------------------

function initiateWebRTC(isInitiator) {
    peerConnection = new RTCPeerConnection(rtcConfig);

    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            socket.emit('signal', { roomId: roomId, signal: { candidate: event.candidate } });
        }
    };

    if (isInitiator) {
        dataChannel = peerConnection.createDataChannel('fileTransfer');
        setupDataChannelHandlers();

        peerConnection.createOffer().then(offer => {
            return peerConnection.setLocalDescription(offer);
        }).then(() => {
            socket.emit('signal', { roomId: roomId, signal: { sdp: peerConnection.localDescription } });
        });
    } else {
        peerConnection.ondatachannel = (event) => {
            dataChannel = event.channel;
            setupDataChannelHandlers();
        };
    }
}

function setupDataChannelHandlers() {
    dataChannel.binaryType = 'arraybuffer';

    dataChannel.onopen = () => {
        statusText.innerText = "🔗 P2P Connection Securely Established! Ready to share.";
        fileInput.removeAttribute('disabled');
    };

    dataChannel.onclose = () => {
        statusText.innerText = "Connection closed.";
        fileInput.setAttribute('disabled', 'true');
        sendBtn.setAttribute('disabled', 'true');
    };

    dataChannel.onmessage = (event) => {
        if (typeof event.data === 'string') {
            const message = JSON.parse(event.data);
            if (message.type === 'meta') {
                incomingFileInfo = message;
                receiveBuffer = [];
                receivedSize = 0;
                progressContainer.classList.remove('hidden');
                statusText.innerText = `Receiving: ${message.name}`;
            }
        } else {
            receiveBuffer.push(event.data);
            receivedSize += event.data.byteLength;
            
            const progress = (receivedSize / incomingFileInfo.size) * 100;
            progressBar.style.width = `${progress}%`;

            if (receivedSize === incomingFileInfo.size) {
                const receivedBlob = new Blob(receiveBuffer);
                const downloadLink = document.createElement('a');
                downloadLink.href = URL.createObjectURL(receivedBlob);
                downloadLink.download = incomingFileInfo.name;
                downloadLink.innerText = `⬇️Click Here to Download ${incomingFileInfo.name}`;
                downloadLink.className = "download-link";
                
                statusText.innerHTML = "";
                statusText.appendChild(downloadLink);
                progressContainer.classList.add('hidden');
            }
        }
    };
}

fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
        sendBtn.removeAttribute('disabled');
    }
});

sendBtn.addEventListener('click', () => {
    const file = fileInput.files[0];
    if (!file) return;

    const metaData = {
        type: 'meta',
        name: file.name,
        size: file.size
    };
    dataChannel.send(JSON.stringify(metaData));

    progressContainer.classList.remove('hidden');
    statusText.innerText = `Sending: ${file.name}`;

    const chunkSize = 16384; 
    let offset = 0;
    const fileReader = new FileReader();
    
    fileReader.onload = (e) => {
        dataChannel.send(e.target.result);
        offset += e.target.result.byteLength;

        const progress = (offset / file.size) * 100;
        progressBar.style.width = `${progress}%`;

        if (offset < file.size) {
            readNextChunk();
        } else {
            statusText.innerText = "✅ File Sent Successfully!";
            progressContainer.classList.add('hidden');
        }
    };

    function readNextChunk() {
        const slice = file.slice(offset, offset + chunkSize);
        fileReader.readAsArrayBuffer(slice);
    }

    readNextChunk();
});