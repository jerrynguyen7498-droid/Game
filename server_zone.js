require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const fs = require('fs');
const http = require('http');            
const { Server } = require('socket.io'); 

const Character = require('./models/Character'); 

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.argv[2] || 3001;
const DB_NAME = process.argv[3] || 'ninjagame_s1';

mongoose.connect(`mongodb://127.0.0.1:27017/${DB_NAME}`).then(() => console.log(`✅ ZONE S${PORT}: Đã kết nối DB ${DB_NAME}`)).catch(err => console.error(err));

app.post('/api/check-character', async (req, res) => {
    try {
        const { username, serverId } = req.body;
        const character = await Character.findOne({ username, serverId });
        if (character) res.json({ success: true, hasCharacter: true, data: character });
        else res.json({ success: true, hasCharacter: false }); 
    } catch (error) { res.status(500).json({ success: false }); }
});

// 🟢 TẠO NHÂN VẬT: LỰC CHIẾN ĐÃ ĐƯỢC TÍNH TỰ ĐỘNG TỪ FILE CHARACTERS.JSON
app.post('/api/characters/create', async (req, res) => {
    try {
        const { username, serverId, nickname, avatarId } = req.body;
        
        const existName = await Character.findOne({ nickname: { $regex: new RegExp("^" + nickname + "$", "i") } });
        if (existName) return res.status(400).json({ success: false, message: 'Tên đã có người sử dụng!' });

        let charConfig = {};
        try {
            const rawChars = fs.readFileSync('./server/characters.json', 'utf-8'); 
            charConfig = JSON.parse(rawChars);
        } catch (e) { console.error("Lỗi đọc characters.json", e); }

        const baseStats = charConfig[avatarId] || { baseHp: 1000, baseAtk: 100, baseDef: 50, baseCrit: 5, baseCritResist: 0, baseControl: 0 };
        
        // 🟢 CÔNG THỨC CHUẨN: Lực chiến = Máu*0.5 + Công*5 + Thủ*5
        const initialPower = Math.floor(baseStats.baseHp * 0.5 + baseStats.baseAtk * 5 + baseStats.baseDef * 5);

        const newChar = new Character({ 
            username, serverId, nickname, avatarId,
            inventory: [],
            equipment: { VuKhi: null, Ao: null, Quan: null, Giay: null, Mu: null, Vai: null, Uyen: null, NgocBoi: null },
            currency: { copper: 0, gold: 0, diamond: 0 },
            stats: {
                level: 1, exp: 0, 
                power: initialPower, // 🟢 ÁP DỤNG LỰC CHIẾN VỪA TÍNH CHỨ KHÔNG GHI CỨNG 5000 NỮA
                hp: baseStats.baseHp, maxHp: baseStats.baseHp, mp: 500,
                attack: baseStats.baseAtk, defense: baseStats.baseDef,
                critRate: baseStats.baseCrit, critResist: baseStats.baseCritResist, control: baseStats.baseControl,
                stamina: 100, maxStamina: 100, realmLevel: 1, realmSubLevel: 1
            }
        });
        await newChar.save();
        res.json({ success: true, message: "Tạo thành công!", data: newChar });
    } catch (error) { res.status(500).json({ success: false, message: "Lỗi server!" }); }
});

app.post('/api/save-player-data', async (req, res) => {
    try {
        const { username, serverId, x, y, data } = req.body;
        await Character.findOneAndUpdate(
            { username, serverId },
            { 
                $set: { 
                    'position.x': x, 'position.y': y,
                    'currentQuestId': data.currentQuestId, 'stats': data.stats,
                    'skillLevels': data.skillLevels, 'currency': data.currency,
                    'vip': data.vip, 'avatarId': data.avatarId
                } 
            }
        );
        res.json({ success: true });
    } catch (error) { res.status(500).json({ success: false }); }
});

app.get('/api/quests', (req, res) => {
    try {
        const rawData = fs.readFileSync('./server/questConfig.json', 'utf-8');
        res.json({ success: true, data: JSON.parse(rawData) });
    } catch (error) { res.status(500).json({ success: false }); }
});

app.get('/api/items-config', (req, res) => {
    try {
        const data = fs.readFileSync('./server/itemConfig.json', 'utf-8');
        res.json({ success: true, data: JSON.parse(data) });
    } catch (error) { res.json({ success: false }); }
});

app.get('/api/characters-config', (req, res) => {
    try {
        const data = fs.readFileSync('./server/characters.json', 'utf-8');
        res.json({ success: true, data: JSON.parse(data) });
    } catch (error) { res.json({ success: false }); }
});

// 🟢 MỞ CỔNG MỚI ĐỂ GAME TẢI CHỈ SỐ SKILL TỪ SKILLS.JSON
app.get('/api/skills-config', (req, res) => {
    try {
        const data = fs.readFileSync('./server/skills.json', 'utf-8');
        res.json({ success: true, data: JSON.parse(data) });
    } catch (error) { res.json({ success: false }); }
});

app.post('/api/save-data', async (req, res) => {
    try {
        const { username, serverId, inventory, equipment, currency, stats } = req.body;
        let character = await Character.findOne({ username, serverId });
        if (!character) return res.status(404).json({ success: false });

        if (inventory) character.inventory = inventory; 
        if (equipment) character.equipment = equipment;
        if (currency) character.currency = currency;
        if (stats) character.stats = stats;

        character.markModified('inventory'); character.markModified('equipment');
        character.markModified('currency'); character.markModified('stats'); 

        await character.save(); 
        res.json({ success: true, message: "Đã lưu game!" });
    } catch (error) { res.status(500).json({ success: false }); }
});

// API 7: TRẢ NHIỆM VỤ, NHẬN THƯỞNG
app.post('/api/complete-quest', async (req, res) => {
    try {
        const { username, serverId, questId } = req.body;
        
        const questConfig = JSON.parse(fs.readFileSync('./server/questConfig.json', 'utf-8'));
        const levelConfig = JSON.parse(fs.readFileSync('./server/levelConfig.json', 'utf-8'));
        const itemConfig = JSON.parse(fs.readFileSync('./server/itemConfig.json', 'utf-8'));
        
        const quest = questConfig[questId.toString()];
        if (!quest) return res.status(400).json({ success: false });

        let character = await Character.findOne({ username, serverId });
        if (!character) return res.status(404).json({ success: false });

        if (!character.currency) character.currency = { copper: 0, gold: 0, diamond: 0 };
        let inv = JSON.parse(JSON.stringify(character.inventory || []));
        if (!Array.isArray(inv)) inv = [];

        if (quest.rewards) {
            quest.rewards.forEach(r => {
                let itemInfo = itemConfig[r.id.toString()];
                if (itemInfo) {
                    if (itemInfo.type === "currency") {
                        if (r.id === 1) character.currency.copper += r.amount;
                        if (r.id === 2) character.currency.gold += r.amount;
                        if (r.id === 3) character.currency.diamond += r.amount;
                        if (r.id === 4) character.stats.exp += r.amount;
                    } else {
                        let amountToAdd = parseInt(r.amount) || 1;
                        let maxStack = parseInt(itemInfo.maxStack) || 1;
                        let itemIdStr = r.id.toString();

                        for (let i = 0; i < inv.length; i++) {
                            let slot = inv[i];
                            if (slot && slot.id === itemIdStr && slot.count < maxStack) {
                                let canAdd = Math.min(amountToAdd, maxStack - slot.count);
                                slot.count += canAdd;
                                amountToAdd -= canAdd;
                                if (amountToAdd <= 0) break; 
                            }
                        }

                        while (amountToAdd > 0) {
                            let emptyIdx = inv.findIndex(slot => slot === null || slot === undefined);
                            let newCount = Math.min(amountToAdd, maxStack);

                            if (emptyIdx !== -1) {
                                inv[emptyIdx] = { id: itemIdStr, count: newCount };
                                amountToAdd -= newCount;
                            } else if (inv.length < 30) {
                                inv.push({ id: itemIdStr, count: newCount });
                                amountToAdd -= newCount;
                            } else break;
                        }
                    }
                }
            });
        }

        character.inventory = inv;
        let currentLevel = character.stats.level;
        let nextLevelInfo = levelConfig[(currentLevel + 1).toString()];

        while (nextLevelInfo && character.stats.exp >= nextLevelInfo.maxExp) {
            character.stats.exp -= nextLevelInfo.maxExp; 
            character.stats.level += 1;                  
            currentLevel = character.stats.level;
            nextLevelInfo = levelConfig[(currentLevel + 1).toString()]; 
        }

        character.currentQuestId = quest.nextQuestId;
        character.markModified('inventory');
        character.markModified('currency');
        await character.save(); 
        
        res.json({ success: true, nextQuestId: quest.nextQuestId, data: character });
    } catch (error) { res.status(500).json({ success: false }); }
});

const playersInServer = {}; 
io.on('connection', (socket) => {
    socket.on('player_join', (data) => {
        playersInServer[socket.id] = data; 
        socket.emit('current_players', playersInServer);
        socket.broadcast.emit('new_player_joined', { id: socket.id, data: data });
    });
    socket.on('player_move', (pos) => {
        if (playersInServer[socket.id]) {
            playersInServer[socket.id].x = pos.x;
            playersInServer[socket.id].y = pos.y;
            socket.broadcast.emit('player_moved', { id: socket.id, x: pos.x, y: pos.y });
        }
    });
    socket.on('player_use_skill', (skillId) => {
        socket.broadcast.emit('player_used_skill', { id: socket.id, skillId: skillId });
    });
    socket.on('chat_message', (data) => {
        io.emit('receive_chat', data); 
    });
    socket.on('disconnect', () => {
        delete playersInServer[socket.id];
        io.emit('player_left', socket.id);
    });
});
server.listen(PORT, () => console.log(`🚀 ZONE SERVER ĐÃ BẬT MẠNG tại Port: ${PORT}`));