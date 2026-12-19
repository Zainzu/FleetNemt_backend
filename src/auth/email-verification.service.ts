import { Injectable } from '@nestjs/common';
import { VerificationPurpose } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { VerificationCodeService } from './verification-code.service';

const PURPOSE = VerificationPurpose.EMAIL_VERIFICATION;

/** Emails and checks email-verification codes. Used by registration, resend and login. */
@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly codes: VerificationCodeService,
    private readonly mail: MailService,
  ) {}

  /**
   * Emails a new code unless one was sent within the cooldown.
   * Returns the seconds left to wait: 0 means a code was just sent.
   */
  async send(userId: string, email: string): Promise<number> {
    const wait = await this.codes.secondsUntilResend(userId, PURPOSE);
    if (wait > 0) return wait;

    const code = await this.codes.issue(userId, PURPOSE);
    await this.mail.sendVerificationCode(email, code);
    return 0;
  }

  verify(userId: string, code: string): Promise<void> {
    return this.codes.verify(userId, PURPOSE, code);
  }
}
