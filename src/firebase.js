
import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const firebaseConfig = {
  apiKey: "AIzaSyCWBGyTTmJyR8OSnjAg1dFSTf-S4b6Y-sk",
  authDomain: "smartguard-ee8a6.firebaseapp.com",
  databaseURL: "https://smartguard-ee8a6-default-rtdb.firebaseio.com",
  projectId: "smartguard-ee8a6",
  storageBucket: "smartguard-ee8a6.firebasestorage.app",
  messagingSenderId: "110914995493",
  appId: "1:110914995493:web:0d80df108ba64f5a1c86cc"
}

const app = initializeApp(firebaseConfig)

export const auth = getAuth(app)

export const googleProvider = new GoogleAuthProvider()

googleProvider.setCustomParameters({
  prompt: 'select_account'
})

export const db = getFirestore(app)

export default app
