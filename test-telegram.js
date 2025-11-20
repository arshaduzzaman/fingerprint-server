const TelegramBot = require('node-telegram-bot-api')

// Initialize Telegram Bot
const bot = new TelegramBot('8203921042:AAFS1fVCVvoCi1GgiyhfdFcILNh7GCSjPsk', { polling: false })
const TELEGRAM_GROUP_ID = '-5098719805'

// Send test message
async function sendTestMessage() {
    try {
        const message = `🧪 *Test Message*\n\n` +
                       `✅ Telegram bot is working correctly!\n` +
                       `⏰ Time: ${new Date().toLocaleString('en-US', { 
                           timeZone: 'Asia/Karachi',
                           dateStyle: 'medium',
                           timeStyle: 'short'
                       })}\n\n` +
                       `This is a test notification from your attendance monitoring system.`;
        
        const result = await bot.sendMessage(TELEGRAM_GROUP_ID, message, { parse_mode: 'Markdown' });
        console.log('✅ Test message sent successfully!');
        console.log('Message ID:', result.message_id);
        console.log('Chat ID:', result.chat.id);
        console.log('Chat Title:', result.chat.title);
    } catch (error) {
        console.error('❌ Error sending test message:', error.message);
        if (error.response) {
            console.error('Response:', error.response.body);
        }
    }
}

sendTestMessage();

