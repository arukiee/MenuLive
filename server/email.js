import nodemailer from 'nodemailer';

export async function sendEmailCode(email, code) {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_PORT = '587' } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    if (!SMTP_USER && !SMTP_PASS && process.env.OTP_CONSOLE === 'true' &&
        process.env.NODE_ENV !== 'production' && (process.env.HOST || '127.0.0.1') === '127.0.0.1') {
      console.log('MenuLive local verification code:', code);
      return;
    }
    throw new Error('SMTP configuration missing');
  }
  const mail = nodemailer.createTransport({
    host: SMTP_HOST, port: Number(SMTP_PORT), secure: SMTP_PORT === '465',
    requireTLS: true, auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  });
  await mail.sendMail({
    from: SMTP_USER, to: email, subject: 'Your MenuLive verification code',
    text: 'Your MenuLive code is ' + code + '. It expires in five minutes. Do not share it with anyone.',
  });
}
