const express = require('express');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const axios = require('axios');

// Configuração básica
const app = express();
app.use(express.json());

// Cliente WhatsApp
const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: { headless: true, args: ['--no-sandbox'] }
});

// Estado simples
let botOnline = false;
let conversations = new Map();

// =================== SISTEMA DE IA GRATUITA ===================

// Respostas inteligentes por padrões
const smartResponses = {
    greetings: {
        patterns: ['oi', 'olá', 'hello', 'hey', 'bom dia', 'boa tarde', 'boa noite', 'eai', 'salve'],
        responses: [
            'Oi {name}! Como posso ajudar? 😊',
            'Olá {name}! Tudo bem?',
            'Hey {name}! Em que posso ser útil?'
        ]
    },
    thanks: {
        patterns: ['obrigado', 'obrigada', 'valeu', 'thanks', 'vlw'],
        responses: [
            'De nada, {name}! 😄',
            'Sempre às ordens!',
            'Fico feliz em ajudar! ✨'
        ]
    },
    help: {
        patterns: ['ajuda', 'help', 'socorro', 'não sei'],
        responses: [
            'Estou aqui para ajudar, {name}! Me diga o que precisa.',
            'Como posso te auxiliar, {name}?',
            'Fale comigo, {name}! Vou tentar ajudar.'
        ]
    },
    time: {
        patterns: ['que horas', 'hora', 'time'],
        responses: [`São ${new Date().toLocaleTimeString('pt-BR')} agora! ⏰`]
    },
    weather: {
        patterns: ['tempo', 'clima', 'chuva', 'sol'],
        responses: [
            'Não tenho acesso ao clima, mas recomendo verificar um app de tempo! 🌤️',
            'Para clima, use o Google ou um app especializado! ⛅'
        ]
    },
    compliments: {
        patterns: ['você é legal', 'gosto de você', 'é inteligente', 'bacana'],
        responses: [
            'Muito obrigado, {name}! Você também é legal! 😊',
            'Fico feliz que pense assim, {name}! ❤️',
            'Que gentil, {name}! Adoro conversar com você!'
        ]
    }
};

// Função principal de IA
async function generateAIResponse(message, userName) {
    const msg = message.toLowerCase();
    
    // 1. Tentar Ollama primeiro (se disponível)
    try {
        const ollamaResponse = await axios.post('http://localhost:11434/api/generate', {
            model: 'llama3.2:1b',
            prompt: `Você é um assistente amigável do WhatsApp. Responda em português de forma natural e concisa para: "${message}". Usuário: ${userName}`,
            stream: false
        });
        return ollamaResponse.data.response;
    } catch (error) {
        console.log('Ollama não disponível, usando sistema local...');
    }

    // 2. Sistema de padrões inteligente
    for (const [category, config] of Object.entries(smartResponses)) {
        if (config.patterns.some(pattern => msg.includes(pattern))) {
            const response = config.responses[Math.floor(Math.random() * config.responses.length)];
            return response.replace('{name}', userName);
        }
    }

    // 3. Respostas contextuais baseadas no conteúdo
    if (msg.includes('como') && msg.includes('você')) {
        return `Oi ${userName}! Sou um bot de IA. Posso conversar, ajudar com informações e responder perguntas! 🤖`;
    }
    
    if (msg.includes('nome')) {
        return `Eu sou seu assistente de IA, ${userName}! Pode me chamar de Bot. Como posso ajudar?`;
    }

    if (msg.includes('fazer') || msg.includes('pode')) {
        return `${userName}, posso conversar, responder perguntas, dar sugestões e muito mais! O que você gostaria de saber?`;
    }

    if (msg.includes('tchau') || msg.includes('bye') || msg.includes('até')) {
        return `Até logo, ${userName}! Foi ótimo conversar com você! 👋`;
    }

    // 4. Análise de sentimento simples
    const positiveWords = ['bom', 'ótimo', 'legal', 'show', 'perfeito', 'excelente'];
    const negativeWords = ['ruim', 'péssimo', 'problema', 'erro', 'chato'];
    
    if (positiveWords.some(word => msg.includes(word))) {
        return `Que bom saber disso, ${userName}! Fico feliz! 😊`;
    }
    
    if (negativeWords.some(word => msg.includes(word))) {
        return `Entendo, ${userName}. Se posso ajudar de alguma forma, me diga! Estou aqui para isso. 💪`;
    }

    // 5. Respostas padrão inteligentes
    const defaultResponses = [
        `Interessante, ${userName}! Pode me contar mais sobre isso?`,
        `${userName}, não tenho certeza, mas vamos conversar sobre isso!`,
        `Boa pergunta, ${userName}! O que mais você gostaria de saber?`,
        `${userName}, essa é uma questão interessante. Me dê mais detalhes!`,
        `Hmm ${userName}, deixe-me pensar... Pode reformular a pergunta?`
    ];

    return defaultResponses[Math.floor(Math.random() * defaultResponses.length)];
}

// =================== WHATSAPP HANDLERS ===================

client.on('qr', (qr) => {
    console.log('🔍 Escaneie o QR Code com seu WhatsApp:');
    qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
    console.log('✅ WhatsApp conectado!');
    botOnline = true;
});

client.on('message', async (message) => {
    // Ignorar mensagens próprias e grupos
    if (message.fromMe || message.from.includes('@g.us')) return;

    try {
        const contact = await message.getContact();
        const userName = contact.pushname || 'Amigo';
        const userId = message.from;

        console.log(`📱 ${userName}: ${message.body}`);

        // Comandos especiais
        if (message.body.startsWith('/')) {
            await handleCommand(message, userName);
            return;
        }

        // Indicador de digitando
        const chat = await message.getChat();
        chat.sendStateTyping();

        // Gerar resposta inteligente
        const response = await generateAIResponse(message.body, userName);
        
        // Enviar resposta
        await message.reply(response);
        console.log(`🤖 Resposta: ${response}`);

        // Salvar no histórico simples
        if (!conversations.has(userId)) conversations.set(userId, []);
        conversations.get(userId).push({ user: message.body, bot: response });
        
        // Manter apenas últimas 5 mensagens
        if (conversations.get(userId).length > 5) {
            conversations.get(userId).shift();
        }

    } catch (error) {
        console.error('❌ Erro:', error);
        await message.reply('Ops, algo deu errado! Tente novamente.');
    }
});

// Comandos especiais
async function handleCommand(message, userName) {
    const cmd = message.body.toLowerCase();
    
    switch (cmd) {
        case '/help':
            await message.reply(`🤖 *Comandos:*
/help - Esta ajuda
/status - Status do bot
/info - Sobre o bot

Ou apenas converse comigo, ${userName}! 😊`);
            break;
            
        case '/status':
            await message.reply(`✅ *Status do Bot:*
🔌 WhatsApp: Online
🤖 IA: Sistema Local + Ollama
📊 Conversas ativas: ${conversations.size}
⏰ Online desde: ${new Date().toLocaleString('pt-BR')}`);
            break;
            
        case '/info':
            await message.reply(`🤖 *WhatsApp AI Bot*
💡 Bot inteligente 100% gratuito
🧠 IA local sem custos
🔒 Seus dados ficam seguros
❤️ Feito para ${userName}!`);
            break;
            
        default:
            await message.reply('Comando não reconhecido. Use /help para ver os comandos.');
    }
}

// =================== API SIMPLES ===================

app.get('/', (req, res) => {
    res.send(`
    <h1>🤖 WhatsApp AI Bot</h1>
    <p><strong>Status:</strong> ${botOnline ? '✅ Online' : '❌ Offline'}</p>
    <p><strong>Conversas:</strong> ${conversations.size}</p>
    <p><strong>Endpoints:</strong></p>
    <ul>
        <li>GET /status - Status do bot</li>
        <li>POST /send - Enviar mensagem</li>
    </ul>
    `);
});

app.get('/status', (req, res) => {
    res.json({
        online: botOnline,
        conversations: conversations.size,
        timestamp: new Date().toISOString()
    });
});

app.post('/send', async (req, res) => {
    const { number, message } = req.body;
    
    if (!number || !message) {
        return res.status(400).json({ error: 'Número e mensagem obrigatórios' });
    }

    try {
        const chatId = number.includes('@') ? number : `${number}@c.us`;
        await client.sendMessage(chatId, message);
        res.json({ success: true, message: 'Enviado!' });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao enviar' });
    }
});

// =================== INICIALIZAÇÃO ===================

const PORT = process.env.PORT || 3000;

console.log('🚀 Iniciando WhatsApp AI Bot...');
client.initialize();

app.listen(PORT, () => {
    console.log(`🌐 Servidor rodando em http://localhost:${PORT}`);
    console.log('📱 Aguardando QR Code...');
});