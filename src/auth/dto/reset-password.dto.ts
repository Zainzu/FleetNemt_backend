import { AcceptInvitationDto } from './accept-invitation.dto';

/** The token from the emailed link and the new password, same rules as an invitation. */
export class ResetPasswordDto extends AcceptInvitationDto {}
