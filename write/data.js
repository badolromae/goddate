// 작성형 신청 — 데이터 층 (참가자 화면과 관리 화면이 함께 씁니다)
//  · 보통: Firebase(config.js의 설정)에 저장합니다.
//  · 주소 끝에 ?mock=1 을 붙이면: 서버에 연결하지 않고 이 브라우저 안의 가짜 저장소로 동작합니다(시험·미리보기용).
//
// 저장 위치(Firestore)
//   write_sessions/{질문id}            {title, askName, open, date, createdAt}
//   write_sessions/{질문id}/answers/{폰번호}  {answer, name, at}   ← 폰 하나당 문서 하나
export const LIMITS = { title: 60, answer: 60, name: 20 };
export const isMock = () => new URLSearchParams(location.search).get('mock') === '1';
export const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

/* 글자 정리: 줄바꿈·제어문자는 띄어쓰기로, 앞뒤 공백 제거, 연속 공백 하나로 */
export const clean = v => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

/* 입력 검사(서버 규칙과 같은 기준). 문제가 없으면 null, 있으면 안내 문구 */
export function checkAnswer(sess, { answer, name }) {
  if (!answer) return '답을 적어 주세요';
  if (answer.length > LIMITS.answer) return '답은 ' + LIMITS.answer + '자까지 쓸 수 있어요';
  if (sess && sess.askName) {
    if (!name) return '이름을 적어 주세요';
    if (name.length > LIMITS.name) return '이름은 ' + LIMITS.name + '자까지 쓸 수 있어요';
  }
  return null;
}

/* Firebase 시각 / 가짜 저장소 시각(숫자)을 Date로 */
export const tsDate = v => (v && v.toDate ? v.toDate() : (typeof v === 'number' ? new Date(v) : null));

export async function createStore() { return isMock() ? mockStore() : fbStore(); }

/* ============================ 진짜(Firebase) ============================ */
async function fbStore() {
  const cfg = (window.APP_CONFIG || {}).firebase;
  if (!cfg) throw new Error('config');
  const [appM, authM, fsM] = await Promise.all([
    import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = appM.initializeApp(cfg), auth = authM.getAuth(app), db = fsM.getFirestore(app);
  const { doc, collection, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, serverTimestamp } = fsM;
  const sRef = id => doc(db, 'write_sessions', id);
  const aCol = id => collection(db, 'write_sessions', id, 'answers');
  return {
    mock: false,
    onAuth: cb => authM.onAuthStateChanged(auth, cb),
    login: (e, p) => authM.signInWithEmailAndPassword(auth, e, p),
    logout: () => authM.signOut(auth),
    watchSession: (id, cb, err) => onSnapshot(sRef(id), s => cb(s.exists() ? { id: s.id, ...s.data() } : null), err),
    async getAnswer(id, dev) { const s = await getDoc(doc(aCol(id), dev)); return s.exists() ? s.data() : null; },
    saveAnswer: (id, dev, { answer, name }) => setDoc(doc(aCol(id), dev), { answer, name, at: serverTimestamp() }),
    watchSessions: (cb, err) => onSnapshot(query(collection(db, 'write_sessions'), orderBy('createdAt', 'desc')),
      s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), err),
    async createSession({ title, askName, date }) {
      const r = await addDoc(collection(db, 'write_sessions'), { title, askName: !!askName, open: true, date, createdAt: serverTimestamp() });
      return r.id;
    },
    updateSession: (id, patch) => updateDoc(sRef(id), patch),
    async deleteSession(id) { const s = await getDocs(aCol(id)); await Promise.all(s.docs.map(d => deleteDoc(d.ref))); await deleteDoc(sRef(id)); },
    watchAnswers: (id, cb, err) => onSnapshot(aCol(id), s => cb(s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))), err),
    deleteAnswer: (id, aid) => deleteDoc(doc(aCol(id), aid)),
  };
}

/* ============================ 가짜(?mock=1) ============================ */
function mockStore() {
  const KEY = 'write_mock_v1';
  const now = Date.now(), day = new Date().toLocaleDateString('sv-SE');
  const seed = {
    sessions: {
      demo1234: { title: '차량번호 작성해주세요', askName: true, open: true, date: day, createdAt: now },
      demo5678: { title: '알레르기가 있으면 적어 주세요', askName: false, open: false, date: day, createdAt: now - 86400000 },
    },
    answers: {
      demo1234: {
        d1: { answer: '12가 3456', name: '김하나', at: now - 540000 }, d2: { answer: '34나 7890', name: '이둘', at: now - 420000 },
        d3: { answer: '56다 1234', name: '박셋', at: now - 300000 }, d4: { answer: '78라 5678', name: '최넷', at: now - 180000 },
        d5: { answer: '90마 4321', name: '정다섯', at: now - 60000 },
      },
      demo5678: { d6: { answer: '땅콩', name: '', at: now - 90000000 } },
    },
  };
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } };
  const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} };
  let data = load(); if (!data) { data = seed; save(data); }
  const subs = new Set();
  const notify = () => subs.forEach(f => f());
  addEventListener('storage', e => { if (e.key === KEY) { data = load() || data; notify(); } });
  const commit = fn => { data = load() || data; fn(data); save(data); notify(); };
  const watch = (read, cb) => { const f = () => cb(read()); subs.add(f); setTimeout(f, 0); return () => subs.delete(f); };
  const rid = () => Math.random().toString(36).slice(2, 10);
  return {
    mock: true,
    onAuth: cb => { setTimeout(() => cb({ email: 'mock@local' }), 0); return () => {}; },
    login: async () => {}, logout: async () => { location.reload(); },
    watchSession: (id, cb) => watch(() => (data.sessions[id] ? { id, ...data.sessions[id] } : null), cb),
    getAnswer: async (id, dev) => (data.answers[id] && data.answers[id][dev]) || null,
    saveAnswer: async (id, dev, { answer, name }) => {
      const s = data.sessions[id];
      if (!s) throw new Error('없는 질문');
      if (s.open === false) throw new Error('마감');
      const bad = checkAnswer(s, { answer, name }); if (bad) throw new Error(bad);
      commit(d => { (d.answers[id] = d.answers[id] || {})[dev] = { answer, name, at: Date.now() }; });
    },
    watchSessions: (cb) => watch(() => Object.entries(data.sessions).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.createdAt - a.createdAt), cb),
    createSession: async ({ title, askName, date }) => { const id = rid(); commit(d => { d.sessions[id] = { title, askName: !!askName, open: true, date, createdAt: Date.now() }; }); return id; },
    updateSession: async (id, patch) => commit(d => { Object.assign(d.sessions[id], patch); }),
    deleteSession: async id => commit(d => { delete d.sessions[id]; delete d.answers[id]; }),
    watchAnswers: (id, cb) => watch(() => Object.entries(data.answers[id] || {}).map(([k, v]) => ({ id: k, ...v })), cb),
    deleteAnswer: async (id, aid) => commit(d => { if (d.answers[id]) delete d.answers[id][aid]; }),
  };
}
