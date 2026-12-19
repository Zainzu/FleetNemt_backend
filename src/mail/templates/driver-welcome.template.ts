/** Names come from user input, so escape them before putting them in HTML. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function driverWelcomeTemplate(
  firstName: string,
  companyName: string,
  tempPassword: string,
) {
  const name = escapeHtml(firstName);
  const company = escapeHtml(companyName);
  return {
    subject: `Welcome to ${companyName} on FleetNemt`,
    text: `Hi ${firstName}, ${companyName} has added you as a driver on FleetNemt. Log in to the FleetNemt driver app with this email and your temporary password: ${tempPassword}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px;">
        <h2>Welcome, ${name}!</h2>
        <p><strong>${company}</strong> has added you as a driver on FleetNemt.</p>
        <p>Log in to the FleetNemt driver app with this email address and your temporary password:</p>
        <p style="font-size: 22px; font-weight: bold; letter-spacing: 2px;">${tempPassword}</p>
        <p>Keep this password private.</p>
      </div>
    `,
  };
}
