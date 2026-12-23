import { PASSWORD_RESET } from '../../auth/auth.constants';
import { escapeHtml } from './escape-html';

const EXPIRY = `This link expires in ${PASSWORD_RESET.TTL_HOURS} hour and works once.`;

export function passwordResetTemplate(firstName: string, link: string) {
  return {
    subject: 'Reset your FleetNemt password',
    text: `Hi ${firstName}, use this link to set a new FleetNemt password: ${link} ${EXPIRY} If you didn't ask for it, ignore this email and your password stays the same.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px;">
        <h2>Reset your password</h2>
        <p>Hi ${escapeHtml(firstName)}, use this button to set a new FleetNemt password.</p>
        <p><a href="${escapeHtml(link)}" style="display: inline-block; padding: 12px 20px; background: #1d3a8a; color: #ffffff; text-decoration: none; border-radius: 8px;">Set a new password</a></p>
        <p>${EXPIRY} If you didn't ask for it, ignore this email and your password stays the same.</p>
      </div>
    `,
  };
}
