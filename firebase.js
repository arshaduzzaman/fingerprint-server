const { initializeApp } = require('firebase/app');
const { getFirestore, doc, setDoc, getDoc, Timestamp, collection, query, orderBy, limit, getDocs } = require('firebase/firestore');

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyBKPK8CHyHr9bHnB7Qe7yxcodhDjRirCVM",
  authDomain: "otism-77be2.firebaseapp.com",
  projectId: "otism-77be2",
  storageBucket: "otism-77be2.firebasestorage.app",
  messagingSenderId: "437183258443",
  appId: "1:437183258443:web:0634ab9af11400212192ce",
  measurementId: "G-0S9LH6CMTE"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

// Helper function to add data to a collection
async function addData(collectionName, docId, data) {
  try {
    const docRef = doc(db, collectionName, docId);
    await setDoc(docRef, data);
    console.log(`Document added to ${collectionName} with ID: ${docId}`);
    return true;
  } catch (error) {
    console.error('Error adding document:', error);
    return false;
  }
}

// Helper function to update data in a collection
async function updateData(collectionName, docId, data) {
  try {
    const docRef = doc(db, collectionName, docId);
    await setDoc(docRef, data, { merge: true });
    console.log(`Document updated in ${collectionName} with ID: ${docId}`);
    return true;
  } catch (error) {
    console.error('Error updating document:', error);
    return false;
  }
}

// Helper function to check if document exists
async function documentExists(collectionName, docId) {
  try {
    const docRef = doc(db, collectionName, docId);
    const docSnap = await getDoc(docRef);
    return docSnap.exists();
  } catch (error) {
    console.error('Error checking document:', error);
    return false;
  }
}

// Helper function to add or update data
async function addOrUpdateData(collectionName, docId, data) {
  try {
    const exists = await documentExists(collectionName, docId);
    if (exists) {
      const result = await updateData(collectionName, docId, data);
      return result;
    } else {
      const result = await addData(collectionName, docId, data);
      return result;
    }
  } catch (error) {
    console.error('Error in addOrUpdateData:', error);
    return false;
  }
}

// Helper function to get the last stored attendance log timestamp
async function getLastAttendanceTimestamp() {
  try {
    const attendanceRef = collection(db, 'attendanceLogs');
    const q = query(attendanceRef, orderBy('timestamp', 'desc'), limit(1));
    const querySnapshot = await getDocs(q);
    
    if (!querySnapshot.empty) {
      const lastDoc = querySnapshot.docs[0];
      const lastTimestamp = lastDoc.data().timestamp;
      console.log(`Last stored attendance timestamp: ${lastTimestamp} (${new Date(lastTimestamp)})`);
      return { success: true, timestamp: lastTimestamp };
    } else {
      console.log('No previous attendance logs found in Firebase');
      return { success: true, timestamp: 0 }; // Return 0 if no logs exist
    }
  } catch (error) {
    console.error('Error getting last attendance timestamp:', error);
    return { success: false, timestamp: null, error: error.message }; // Return failure status
  }
}

module.exports = { db, addData, updateData, documentExists, addOrUpdateData, getLastAttendanceTimestamp, Timestamp };