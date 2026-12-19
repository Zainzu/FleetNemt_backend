import { VERIFICATION_CODE } from '../../auth/auth.constants';

export function verificationCodeTemplate(code: string) {
  const minutes = VERIFICATION_CODE.TTL_MINUTES;
  return {
    subject: 'Your FleetNemt verification code',
    text: `Your verification code is ${code}. It expires in ${minutes} minutes.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px;">
        <h2>Verify your email</h2>
        <p>Enter this code to finish creating your FleetNemt account:</p>
        <p style="font-size: 32px; font-weight: bold; letter-spacing: 6px;">${code}</p>
        <p>It expires in ${minutes} minutes. If you didn't sign up, you can ignore this email.</p>
      </div>
    `,
  };
}
