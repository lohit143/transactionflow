import { Check, Circle } from 'lucide-react';
import { accountPasswordMinimum, analyzePassword } from './auth';

type Props = {
  password: string;
  email: string;
  minLength?: number;
};

export default function PasswordStrength({ password, email, minLength = accountPasswordMinimum }: Props) {
  const { lengthOk, hasUpper, hasLower, hasDigit, hasSpecial, notCommonOrEmail, score, label } =
    analyzePassword(password, email, minLength);
  const rules = [
    { ok: lengthOk, text: `At least ${minLength} characters (max 128)` },
    { ok: hasUpper && hasLower, text: 'Uppercase (A-Z) and lowercase (a-z) letters' },
    { ok: hasDigit, text: 'At least one digit (0-9)' },
    { ok: hasSpecial, text: 'At least one special character (!@#$%)' },
    { ok: password.length > 0 && notCommonOrEmail, text: 'Not your email or a common/repeated password' },
  ];

  return (
    <div className="pw-strength" aria-live="polite">
      {password.length > 0 && (
        <div className="pw-strength-meter">
          <div className="pw-strength-bars" data-score={score}>
            {[1, 2, 3, 4].map(step => (
              <span key={step} className={score >= step ? 'active' : ''} />
            ))}
          </div>
          <span className="pw-strength-label" data-score={score}>{label}</span>
        </div>
      )}
      <ul className="pw-strength-rules">
        {rules.map(rule => (
          <li key={rule.text} className={rule.ok ? 'met' : ''}>
            {rule.ok ? <Check size={13} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
            <span>{rule.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
