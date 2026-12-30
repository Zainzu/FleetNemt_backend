import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { AppConfiguration } from '../config/configuration.interface';
import { companyInvitationTemplate } from './templates/company-invitation.template';
import { driverWelcomeTemplate } from './templates/driver-welcome.template';
import { passwordResetCodeTemplate } from './templates/password-reset-code.template';
import { passwordResetTemplate } from './templates/password-reset.template';
import { verificationCodeTemplate } from './templates/verification-code.template';

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: ConfigService<AppConfiguration, true>) {
    const mail = config.get('mail', { infer: true });
    this.from = mail.from;
    this.transporter = createTransport({
      host: mail.host,
      port: mail.port,
      secure: mail.port === 465, // 465 = TLS from the start; 587 upgrades with STARTTLS
      auth: { user: mail.user, pass: mail.password },
    });
  }

  /** Checks the SMTP login at startup, so a wrong password shows up immediately, not on the first signup. */
  async onModuleInit() {
    try {
      await this.transporter.verify();
      this.logger.log('Mail server ready');
    } catch (error) {
      this.logger.error(
        `Mail server unreachable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async sendVerificationCode(to: string, code: string): Promise<void> {
    const { subject, text, html } = verificationCodeTemplate(code);
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject,
      text,
      html,
    });
  }

  async sendPasswordReset(
    to: string,
    firstName: string,
    link: string,
  ): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to,
      ...passwordResetTemplate(firstName, link),
    });
  }

  async sendPasswordResetCode(
    to: string,
    firstName: string,
    code: string,
  ): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to,
      ...passwordResetCodeTemplate(firstName, code),
    });
  }

  async sendCompanyInvitation(
    to: string,
    firstName: string,
    companyName: string,
    link: string,
  ): Promise<void> {
    const { subject, text, html } = companyInvitationTemplate(
      firstName,
      companyName,
      link,
    );
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject,
      text,
      html,
    });
  }

  async sendDriverWelcome(
    to: string,
    firstName: string,
    companyName: string,
    tempPassword: string,
  ): Promise<void> {
    const { subject, text, html } = driverWelcomeTemplate(
      firstName,
      companyName,
      tempPassword,
    );
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject,
      text,
      html,
    });
  }
}
