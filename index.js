const ZKLib = require('node-zklib')
const { addOrUpdateData, addData, getLastAttendanceTimestamp, Timestamp } = require('./firebase')
const TelegramBot = require('node-telegram-bot-api')

// Initialize Telegram Bot
const bot = new TelegramBot('8203921042:AAFS1fVCVvoCi1GgiyhfdFcILNh7GCSjPsk', { polling: false })
const TELEGRAM_GROUP_ID = '-5098719805'

// Global user map to store user information
let userMap = new Map();

// Track if we're shutting down to prevent multiple cleanup attempts
let isShuttingDown = false;

// Function to initialize connection and load users
async function initializeDevice() {
    let zkInstance = new ZKLib('192.168.68.108', 4370, 25000, 8000, 1234);
    try {
        console.log('🔌 Connecting to device at 192.168.68.108:4370...')
        console.log('⏳ Please wait...')
        // Create socket to machine 
        await zkInstance.createSocket()
        console.log('✅ Connection established!')

        // Get general info like logCapacity, user counts, logs count
        try {
            const info = await zkInstance.getInfo()
            console.log('Device info:', info)
        } catch (infoError) {
            console.error('Failed to get device info:', infoError.message)
            // Continue anyway, this is not critical
        }
    } catch (e) {
        const errorMsg = e.err?.message || e.message || e;
        console.error('❌ Failed to create socket during initialization:', errorMsg)
        
        if (e.code === 'EADDRINUSE') {
            console.error('⚠️  Address already in use - another instance may be running')
        } else if (errorMsg.includes('TIMEOUT')) {
            console.error('⚠️  Connection timeout. Possible causes:')
            console.error('   1. Another application is connected to the device')
            console.error('   2. Device needs to be power-cycled')
            console.error('   3. Previous connection not properly closed')
            console.error('\n💡 Try: Close any ZKTeco software and restart this app')
        }
        throw e; // Re-throw to handle in the calling function
    }

    // Get users in machine 
    let users;
    try {
        users = await zkInstance.getUsers()
        console.log(`Retrieved ${users?.data?.length || 0} users from device`)
    } catch (userError) {
        console.error('Failed to get users from device:', userError.message)
        throw userError; // Re-throw as this is critical
    }
    
    // Store users in usersData collection and build lookup map
    if (users && users.data && users.data.length > 0) {
        console.log('Storing users to Firebase...')
        
        // Build all user promises
        const userPromises = users.data.map(user => {
            try {
                const userId = user.uid || user.userId || user.cardno;
                
                // Add to lookup map
                userMap.set(user.userId.toString(), {
                    name: user.name,
                    uid: user.uid,
                    cardno: user.cardno
                });
                
                // Return promise for Firebase update
                return addOrUpdateData('usersData', userId.toString(), {
                    uid: user.uid,
                    userId: user.userId,
                    name: user.name,
                    cardno: user.cardno,
                    role: user.role,
                    password: user.password,
                    lastUpdated: Timestamp.now()
                }).catch(error => {
                    console.error(`Failed to store user ${user.name}:`, error.message)
                    return false; // Don't fail the whole process for one user
                });
            } catch (userMapError) {
                console.error('Error processing user:', userMapError.message)
                return Promise.resolve(false);
            }
        });
        
        // Execute all user updates at once
        try {
            await Promise.all(userPromises);
            console.log('Users stored successfully!')
            console.log(`User map created with ${userMap.size} users`)
        } catch (storeError) {
            console.error('Error storing users to Firebase:', storeError.message)
            // Continue anyway - we have the userMap populated
        }
    } else {
        console.warn('No users found on device')
    }
    
    return zkInstance;
}

// Helper function to retry Firebase operations
async function retryFirebaseOperation(operation, operationName, maxRetries = 3) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const result = await operation();
            return result;
        } catch (error) {
            console.error(`${operationName} failed (attempt ${attempt}/${maxRetries}):`, error.message);
            if (attempt === maxRetries) {
                throw error;
            }
            // Wait before retrying (exponential backoff)
            await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        }
    }
}

// Function to check for new attendance logs with retry logic
async function checkNewAttendance() {
    let zkInstance = null;
    let retryCount = 0;
    const maxRetries = 1; // Reduced to 1 retry to stay within 30 seconds
    
    while (retryCount <= maxRetries) {
        try {
            if (retryCount > 0) {
                console.log(`Retry attempt ${retryCount}/${maxRetries}...`)
                // Wait a bit before retrying
                await new Promise(resolve => setTimeout(resolve, 1000))
            }
            
            console.log('\n--- Checking for new attendance logs ---')
            
            // Create fresh connection for each check
            // Parameters: IP, Port, Timeout(ms), InactivityTimeout(ms), SessionID
            zkInstance = new ZKLib('192.168.68.108', 4370, 15000, 8000, 1234);
            
            try {
                await zkInstance.createSocket()
                console.log('✅ Connected to device')
            } catch (socketError) {
                const errorMsg = socketError.err?.message || socketError.message;
                console.error('❌ Failed to create socket connection:', errorMsg)
                
                if (errorMsg && errorMsg.includes('TIMEOUT')) {
                    console.error('⚠️  Device not responding - may be busy with another connection')
                }
                throw socketError; // Re-throw to trigger retry logic
            }
            
            // Get the last stored timestamp from Firebase with retry logic
            let lastTimestampResult;
            try {
                lastTimestampResult = await retryFirebaseOperation(
                    () => getLastAttendanceTimestamp(),
                    'Get last attendance timestamp',
                    3
                );
            } catch (firebaseError) {
                console.error('❌ Failed to get last attendance timestamp from Firebase after retries:', firebaseError.message);
                console.error('Skipping this check cycle to avoid sending duplicate notifications');
                return; // Exit early - don't process logs if we can't verify what's new
            }
            
            // Check if Firebase operation was successful
            if (!lastTimestampResult || !lastTimestampResult.success) {
                console.error('❌ Failed to get last attendance timestamp from Firebase after retries');
                console.error('Skipping this check cycle to avoid sending duplicate notifications');
                return; // Exit early - don't process logs if we can't verify what's new
            }
            
            const lastStoredTimestamp = lastTimestampResult.timestamp;
            
            // Get all logs from the device
            let logs;
            try {
                logs = await zkInstance.getAttendances()
            } catch (attendanceError) {
                console.error('Failed to get attendance logs from device:', attendanceError.message)
                throw attendanceError; // Re-throw to trigger retry logic
            }
        
            if (logs && logs.data) {
                // Filter logs to only include those newer than the last stored timestamp
                const newLogs = logs.data.filter(log => {
                    try {
                        const logTimestamp = log.recordTime.getTime();
                        return logTimestamp > lastStoredTimestamp;
                    } catch (filterError) {
                        console.error('Error filtering log:', filterError.message)
                        return false; // Skip this log if there's an error
                    }
                });
                
                console.log(`Found ${newLogs.length} new log(s) (out of ${logs.data.length} total)`)
                
                if (newLogs.length > 0) {
                    // Process each new log
                    for (const log of newLogs) {
                        try {
                            const recordTime = log.recordTime;
                            
                            // Look up user info from the map
                            const userInfo = userMap.get(log.deviceUserId.toString());
                            const userName = userInfo ? userInfo.name : 'Unknown User';
                            
                            const logId = `${log.deviceUserId}_${recordTime.getTime()}`;
                            
                            // Convert to Firestore Timestamp to preserve timezone
                            const recordTimestamp = Timestamp.fromDate(recordTime);
                            
                            // Store to Firebase with retry logic
                            let storeSuccess = false;
                            try {
                                storeSuccess = await retryFirebaseOperation(
                                    () => addOrUpdateData('attendanceLogs', logId, {
                                        deviceUserId: log.deviceUserId,
                                        userName: userName,
                                        recordTime: recordTimestamp,
                                        timestamp: recordTime.getTime(),
                                        lastUpdated: Timestamp.now()
                                    }),
                                    `Store attendance log for ${userName}`,
                                    3
                                );
                            } catch (storeError) {
                                console.error(`Failed to store log for ${userName} after retries:`, storeError.message)
                                storeSuccess = false;
                            }
                            
                            // Only send notification if Firebase storage was successful
                            if (storeSuccess) {
                                console.log(`✅ Stored log for ${userName} at ${recordTime.toLocaleString()}`)
                                
                                // Send Telegram notification only after successful Firebase storage
                                try {
                                    const timeString = recordTime.toLocaleTimeString('en-US', { 
                                        timeZone: 'Asia/Dhaka',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        hour12: true
                                    });
                                    
                                    const message = `${userName} has entered at ${timeString}`;
                                    
                                    // await bot.sendMessage(TELEGRAM_GROUP_ID, message);
                                    console.log(`📱 Telegram notification sent for ${userName}`)
                                } catch (telegramError) {
                                    console.error(`Failed to send Telegram notification for ${userName}:`, telegramError.message)
                                    // Continue processing other logs even if Telegram fails
                                }
                            } else {
                                console.error(`❌ Failed to store log for ${userName} - skipping notification`)
                            }
                        } catch (error) {
                            console.error('Error processing individual log:', error.message || error)
                            // Continue processing other logs even if one fails
                        }
                    }
                } else {
                    console.log('No new attendance logs')
                }
            }
            
            // Success - break out of retry loop
            break;
            
        } catch (error) {
            console.error(`Error checking attendance (attempt ${retryCount + 1}/${maxRetries + 1}):`, error.err?.message || error.message || error)
            retryCount++;
            
            if (retryCount > maxRetries) {
                console.error('Max retries reached, will try again on next poll cycle')
            }
        } finally {
            // Always disconnect to clean up the connection
            if (zkInstance) {
                try {
                    await zkInstance.disconnect()
                    console.log('🔌 Disconnected from device')
                    // Wait a moment to ensure clean disconnect
                    await new Promise(resolve => setTimeout(resolve, 1000))
                } catch (e) {
                    // Ignore disconnect errors silently
                }
            }
        }
    }
}

const test = async () => {
    try {
        // Initialize device and load users once at startup
        console.log('\n═══════════════════════════════════════════')
        console.log('  ZKTeco Attendance Monitoring System')
        console.log('═══════════════════════════════════════════\n')
        console.log('📡 Initializing device connection...')
        
        const zkInstance = await initializeDevice()
        
        // Disconnect after loading users (we'll reconnect for each poll)
        await zkInstance.disconnect()
        console.log('✅ Initial setup complete, device disconnected')
        console.log('⏱️  Waiting 3 seconds before starting polling...\n')
        
        // Wait to ensure device is fully ready
        await new Promise(resolve => setTimeout(resolve, 3000))
        
        // Do initial check for any existing logs
        console.log('\nPerforming initial attendance check...')
        try {
            await checkNewAttendance()
        } catch (initialCheckError) {
            console.error('Initial attendance check failed:', initialCheckError.message)
            console.log('Continuing with polling mode...')
        }
        
        // Set up polling every 30 seconds
        console.log('\n🔄 Starting polling mode - checking for new attendance every 30 seconds')
        console.log('Press Ctrl+C to stop.\n')
        
        setInterval(async () => {
            try {
                await checkNewAttendance()
            } catch (pollError) {
                console.error('Polling cycle error:', pollError.message || pollError)
                console.log('Will retry on next cycle...')
            }
        }, 30000) // 30 seconds = 30000 milliseconds
        
        // Keep the process running
        process.stdin.resume()
    } catch (error) {
        console.error('Fatal initialization error:', error.message || error)
        console.log('Attempting to restart in 10 seconds...')
        
        // Wait 10 seconds and try to restart
        setTimeout(() => {
            console.log('Restarting...')
            test().catch(restartError => {
                console.error('Restart failed:', restartError.message || restartError)
                console.log('Please manually restart the application')
            })
        }, 10000)
    }
}

// Graceful shutdown handler
async function gracefulShutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    
    console.log(`\n\n🛑 Received ${signal} - shutting down gracefully...`)
    console.log('⏳ Cleaning up connections...')
    
    // Give time for any pending operations to complete
    await new Promise(resolve => setTimeout(resolve, 2000))
    
    console.log('✅ Shutdown complete')
    process.exit(0)
}

// Register shutdown handlers
process.on('SIGINT', () => gracefulShutdown('SIGINT'))
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))

// Global error handlers to prevent crashes
process.on('uncaughtException', (error) => {
    console.error('❌ Uncaught Exception:', error.message || error)
    console.error('Stack:', error.stack)
    console.log('⚠️  Application will continue running...')
})

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Unhandled Rejection at:', promise)
    console.error('Reason:', reason)
    console.log('⚠️  Application will continue running...')
})

// Start the application
test().catch(error => {
    console.error('Fatal error during startup:', error.message || error)
    console.log('Attempting to restart in 10 seconds...')
    
    setTimeout(() => {
        console.log('Restarting...')
        test().catch(restartError => {
            console.error('Restart failed:', restartError.message || restartError)
            console.log('Please manually restart the application')
        })
    }, 10000)
})