import React, { useEffect, useMemo, useState } from 'react';
import { logAuthAuditEvent } from '../services/authAuditService';
import { validateLicenseKey } from '../lib/licenseCrypto';
import { useAppStore } from '../store/useAppStore';

interface RootAuthModalProps {
  onClose: () => void;
  onSuccess: (durationMinutes: number) => void;
}

const ROOT_AUTH_ATTEMPTS_KEY = 'cica_root_auth_failed_attempts';
const ROOT_AUTH_LOCKOUT_KEY = 'cica_root_auth_lockout_until';
const MAX_ROOT_AUTH_ATTEMPTS = 5;
const ROOT_AUTH_LOCKOUT_MS = 5 * 60 * 1000;

const readFailedAttempts = (): number => {
  if (typeof localStorage === 'undefined') return 0;
  const parsed = parseInt(localStorage.getItem(ROOT_AUTH_ATTEMPTS_KEY) || '0', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const readLockoutUntil = (): number => {
  if (typeof localStorage === 'undefined') return 0;
  const parsed = parseInt(localStorage.getItem(ROOT_AUTH_LOCKOUT_KEY) || '0', 10);
  return Number.isFinite(parsed) && parsed > Date.now() ? parsed : 0;
};

const formatRemaining = (ms: number): string => {
  const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes} perc ${seconds} mp` : `${seconds} mp`;
};

export const RootAuthModal: React.FC<RootAuthModalProps> = ({ onClose, onSuccess }) => {
  const users = useAppStore((state) => state.users);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('Hibás PIN vagy Service kód!');
  const [failedAttempts, setFailedAttempts] = useState<number>(() => readFailedAttempts());
  const [lockoutUntil, setLockoutUntil] = useState<number>(() => readLockoutUntil());
  const [now, setNow] = useState<number>(() => Date.now());

  const rootUser = useMemo(
    () => users.find((u) => u.id === 'user_root') || users.find((u) => u.roleId === 'root'),
    [users]
  );
  const rootPin = (rootUser?.pin || '').trim();

  useEffect(() => {
    if (lockoutUntil <= now) return;
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [lockoutUntil, now]);

  const isLockedOut = lockoutUntil > now;

  const clearFailures = () => {
    setFailedAttempts(0);
    setLockoutUntil(0);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ROOT_AUTH_ATTEMPTS_KEY);
      localStorage.removeItem(ROOT_AUTH_LOCKOUT_KEY);
    }
  };

  const registerFailure = (auditMessage: string, overrideMessage?: string) => {
    const nextAttempts = failedAttempts + 1;
    setError(true);

    if (nextAttempts >= MAX_ROOT_AUTH_ATTEMPTS) {
      const until = Date.now() + ROOT_AUTH_LOCKOUT_MS;
      setFailedAttempts(0);
      setLockoutUntil(until);
      setNow(Date.now());
      setErrorMessage(
        `Túl sok sikertelen próbálkozás. A Root belépés ${Math.round(ROOT_AUTH_LOCKOUT_MS / 60000)} percre zárolva.`
      );
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ROOT_AUTH_ATTEMPTS_KEY, '0');
        localStorage.setItem(ROOT_AUTH_LOCKOUT_KEY, String(until));
      }
    } else {
      setFailedAttempts(nextAttempts);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ROOT_AUTH_ATTEMPTS_KEY, String(nextAttempts));
      }
      setErrorMessage(
        overrideMessage
          ? `${overrideMessage} Hátralévő próbálkozás: ${MAX_ROOT_AUTH_ATTEMPTS - nextAttempts}`
          : `Hibás PIN vagy kód! Hátralévő próbálkozás: ${MAX_ROOT_AUTH_ATTEMPTS - nextAttempts}`
      );
    }

    logAuthAuditEvent('ROOT_AUTH_FAILED', { id: 'unknown', name: 'Ismeretlen kísérletező', roleId: 'guest' }, auditMessage, {
      status: 'FAILED',
    });
    setPassword('');
  };

  const checkAndConsumeServiceCode = (code: string): boolean => {
    const validation = validateLicenseKey(code);
    if (!validation.valid || validation.tier !== 'SERVICE') {
      registerFailure('Érvénytelen Service kód megadási kísérlet', 'Érvénytelen Service kód!');
      return false;
    }

    const usedCodesRaw = localStorage.getItem('cica_used_service_codes') || '[]';
    let usedCodes: string[] = [];
    try {
      usedCodes = JSON.parse(usedCodesRaw);
    } catch (e) {
      usedCodes = [];
    }

    if (usedCodes.includes(code)) {
      registerFailure('Már felhasznált Service kód megadási kísérlet', 'Ez a Service kód már fel lett használva!');
      return false;
    }

    usedCodes.push(code);
    localStorage.setItem('cica_used_service_codes', JSON.stringify(usedCodes));
    return true;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (isLockedOut) {
      setError(true);
      setErrorMessage(`A Root belépés zárolva. Próbálja újra: ${formatRemaining(lockoutUntil - Date.now())}`);
      return;
    }

    const trimmedInput = password.trim();

    if (trimmedInput.startsWith('CICA-SERVICE-')) {
      if (checkAndConsumeServiceCode(trimmedInput)) {
        clearFailures();
        logAuthAuditEvent('ROOT_MODE_ENTER', { id: 'user_root', name: 'Távoli Segítség (Service)', roleId: 'root' }, 'Sikeres ideiglenes Root aktiválás Service kóddal');
        onSuccess(60); // 60 minutes timeout for Service code
      }
      return;
    }

    if (trimmedInput.startsWith('CICA-ROOT-')) {
      const validation = validateLicenseKey(trimmedInput);
      if (validation.valid && validation.tier === 'ROOT') {
        clearFailures();
        logAuthAuditEvent('ROOT_MODE_ENTER', { id: 'user_root', name: 'Root Licenc', roleId: 'root' }, 'Sikeres Root mód aktiválás ROOT licenckulccsal');
        onSuccess(60);
      } else {
        registerFailure('Hibás ROOT licenckulcs megadási kísérlet', 'Érvénytelen ROOT licenckulcs!');
      }
      return;
    }

    if (!rootPin) {
      setError(true);
      setErrorMessage('A Root fiókhoz még nincs PIN kód beállítva. Először állítson be PIN-t a Felhasználók menüben, vagy használjon ROOT / Service kulcsot.');
      setPassword('');
      return;
    }

    if (trimmedInput === rootPin) {
      clearFailures();
      logAuthAuditEvent('ROOT_MODE_ENTER', { id: rootUser?.id || 'user_root', name: rootUser?.name || 'Root Adminisztrátor', roleId: 'root' }, 'Sikeres Root Mód aktiválás PIN kóddal');
      onSuccess(30); // 30 minutes timeout for PIN
    } else {
      setErrorMessage('Hibás PIN vagy Service kód!');
      registerFailure('Hibás Root PIN megadási kísérlet');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4 text-xs border border-purple-100">
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center text-base font-black">
              🔑
            </span>
            <div>
              <h3 className="text-sm font-black text-gray-900">Root Hozzáférés</h3>
              <p className="text-[10px] text-gray-500 font-medium">Adja meg a PIN, ROOT vagy Service kódot</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 font-bold text-base p-1"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-gray-700 font-bold mb-1">PIN / ROOT licenc / Service kód:</label>
            <input
              type="password"
              value={password}
              disabled={isLockedOut}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(false);
              }}
              placeholder="•••• / CICA-ROOT-... / CICA-SERVICE-..."
              autoFocus
              className={`w-full p-3 bg-gray-50 border rounded-xl font-mono text-center text-lg tracking-widest focus:ring-2 focus:bg-white transition disabled:opacity-50 ${
                error || isLockedOut
                  ? 'border-red-500 focus:ring-red-400 bg-red-50 text-red-900'
                  : 'border-gray-300 focus:ring-purple-500'
              }`}
            />
            {error && (
              <p className="text-[11px] font-bold text-red-600 mt-1.5 flex items-center gap-1">
                ⚠️ {errorMessage}
              </p>
            )}
            {isLockedOut && (
              <p className="text-[11px] font-bold text-red-600 mt-1.5">
                ⏳ Újrapróbálás lehetséges: {formatRemaining(lockoutUntil - now)}
              </p>
            )}
          </div>

          <div className="bg-purple-50 p-2.5 rounded-xl border border-purple-200 text-[10px] text-purple-900 leading-snug space-y-1">
            <p>⚡ <strong>Root Mód:</strong> Hozzáférés az SQL sémához, IndexedDB-hez és nyers adatokhoz.</p>
            <p className="text-purple-700 font-medium">A PIN a Root fiókhoz beállított PIN kód. A ROOT licenckulcs és a Service kód (távoli segítség) ideiglenes, egyszer használatos, és nem módosítja az alap licencet.</p>
            <p className="text-purple-700 font-medium">5 sikertelen próbálkozás után a belépés 5 percre zárolódik.</p>
          </div>

          <div className="flex gap-2 justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl transition"
            >
              Mégse
            </button>
            <button
              type="submit"
              disabled={isLockedOut}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-extrabold rounded-xl shadow-xs transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              🔓 Belépés Rootként
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
