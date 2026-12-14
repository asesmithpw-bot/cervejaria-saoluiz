/* Conexão com o banco do PDV da Cervejaria São Luiz (projeto sao-luiz-cervejaria).
 * A configuração abaixo é pública por natureza; a segurança está nas regras do Firestore. */
const V = '12.19.0';
const base = `https://www.gstatic.com/firebasejs/${V}`;
export const { initializeApp } = await import(`${base}/firebase-app.js`);
export const fs = await import(`${base}/firebase-firestore.js`);
export const fa = await import(`${base}/firebase-auth.js`);

export const config = {
  apiKey: 'AIzaSyDy8gXixW5oUyCNVmh6Tq5qBPHTlhFcELw',
  authDomain: 'sao-luiz-cervejaria.firebaseapp.com',
  projectId: 'sao-luiz-cervejaria',
  storageBucket: 'sao-luiz-cervejaria.firebasestorage.app',
  messagingSenderId: '871537300057',
  appId: '1:871537300057:web:659cf1d10aff8929769748',
};
// Modo de teste: só no computador do desenvolvedor (localhost) e com ?emu=1 usa os emuladores locais.
const emu = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emu');
export const app = initializeApp(emu ? { ...config, projectId: 'demo-sao-luiz' } : config);
export const db = fs.getFirestore(app);
export const auth = fa.getAuth(app);
if (emu) { fs.connectFirestoreEmulator(db, '127.0.0.1', 8080); fa.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); }
