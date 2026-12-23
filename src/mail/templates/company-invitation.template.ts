import { INVITATION_TTL_HOURS } from '../../auth/auth.constants';
import { escapeHtml } from './escape-html';

export function companyInvitationTemplate(
  firstName: string,
  companyName: string,
  link: string,
) {
  return {
    subject: `Set up ${companyName} on FleetNemt`,
    text: `Hi ${firstName}, ${companyName} has been registered on FleetNemt and you are its admin. Set your password to get started: ${link} This link expires in ${INVITATION_TTL_HOURS} hours and works once.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px;">
        <h2>Welcome, ${escapeHtml(firstName)}!</h2>
        <p><strong>${escapeHtml(companyName)}</strong> has been registered on FleetNemt and you are its admin.</p>
        <p><a href="${escapeHtml(link)}" style="display: inline-block; padding: 12px 20px; background: #1d3a8a; color: #ffffff; text-decoration: none; border-radius: 8px;">Set your password</a></p>
        <p>This link expires in ${INVITATION_TTL_HOURS} hours and works once. If you weren't expecting it, you can ignore this email.</p>
      </div>
    `,
  };
}
