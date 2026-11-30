"use client";
import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth, db, onAuthStateChanged, signIn, register, signOut as localSignOut, type AuthUser } from '@/lib/firebase';
import { doc, setDoc } from '@/lib/localdb';

type User = AuthUser;

interface AuthContextType {
  user: User | null;
  loading: boolean;
  /** 名稱沿用舊版；現在是開啟「本地帳號登入」視窗 */
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  signInWithGoogle: async () => {},
  logout: async () => {}
});

function LoginModal({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (mode === 'login') await signIn(email, password);
      else await register(email, password, name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失敗');
    } finally { setBusy(false); }
  };

  const input = 'w-full border border-[#E9E5DA] rounded-lg px-3 py-2 text-sm outline-none focus:border-[#C96442]';
  return (
    <div className="fixed inset-0 z-[9999] bg-black/40 flex items-center justify-center" onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()}
        className="bg-white rounded-xl shadow-xl p-6 w-[340px] flex flex-col gap-3">
        <h3 className="font-semibold text-[#1F1D17]">{mode === 'login' ? '登入' : '建立帳號'}</h3>
        {mode === 'register' && (
          <input className={input} placeholder="顯示名稱" value={name} onChange={e => setName(e.target.value)} />
        )}
        <input className={input} type="email" placeholder="Email" required value={email} onChange={e => setEmail(e.target.value)} />
        <input className={input} type="password" placeholder="密碼（至少 6 個字元）" required value={password} onChange={e => setPassword(e.target.value)} />
        {error && <div className="text-xs text-red-600">{error}</div>}
        <button disabled={busy} className="bg-[#C96442] text-white rounded-lg py-2 text-sm hover:bg-[#7A3520] disabled:opacity-60">
          {busy ? '處理中…' : mode === 'login' ? '登入' : '註冊並登入'}
        </button>
        <button type="button" className="text-xs text-[#5A574E] underline"
          onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>
          {mode === 'login' ? '還沒有帳號？建立帳號' : '已有帳號？回到登入'}
        </button>
      </form>
    </div>
  );
}

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [showLogin, setShowLogin] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(async (currentUser) => {
      setUser(currentUser);
      setLoading(false);
      if (currentUser?.email) {
        try {
          await setDoc(doc(db, 'users', currentUser.uid), {
            email: currentUser.email,
            displayName: currentUser.displayName || '',
          }, { merge: true });
        } catch {}
      }
    });
    return () => unsubscribe();
  }, []);

  const signInWithGoogle = async () => { setShowLogin(true); };

  const logout = async () => {
    try {
      await localSignOut();
    } catch (error) {
      console.error("登出失敗", error);
    }
  };

  void auth;
  return (
    <AuthContext.Provider value={{ user, loading, signInWithGoogle, logout }}>
      {children}
      {showLogin && !user && <LoginModal onClose={() => setShowLogin(false)} />}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
