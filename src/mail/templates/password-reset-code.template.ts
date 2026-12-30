import { VERIFICATION_CODE } from '../../auth/auth.constants';
import { escapeHtml } from './escape-html';

export function passwordResetCodeTemplate(firstName: string, code: string) {
  const expiry = `It expires in ${VERIFICATION_CODE.TTL_MINUTES} minutes. If you didn't ask for it, ignore this email and your password stays the same.`;
  return {
    subject: 'Your FleetNemt password reset code',
    text: `Hi ${firstName}, enter this code in the FleetNemt app to set a new password: ${code}. ${expiry}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px;">
        <h2>Reset your password</h2>
        <p>Hi ${escapeHtml(firstName)}, enter this code in the FleetNemt app to set a new password:</p>
        <p style="font-size: 32px; font-weight: bold; letter-spacing: 6px;">${code}</p>
        <p>${expiry}</p>
      </div>
    `,
  };
}
