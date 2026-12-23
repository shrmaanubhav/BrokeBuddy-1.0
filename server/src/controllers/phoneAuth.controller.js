import { FirebaseTokenError } from "../services/firebaseToken.service.js";
import { PhoneLoginError, phoneAuthService } from "../services/phoneAuth.service.js";

const TOKEN_ERROR_STATUS = {
  PHONE_LOGIN_UNAVAILABLE: 503,
  PHONE_NOT_ALLOWED: 403,
};

/**
 * POST /api/auth/phone/firebase { idToken, name?, deviceName? }
 * -> 200 { user, isNewUser, accessToken, expiresIn, refreshToken, refreshExpiresAt }
 * The user comes only from the verified Firebase token, never from the body.
 */
export const createPhoneLoginHandler = (service = phoneAuthService) => async (req, res) => {
  const { idToken, name, deviceName } = req.body ?? {};

  if (typeof idToken !== "string" || !idToken) {
    return res.status(400).json({ msg: "idToken is required", code: "BAD_REQUEST" });
  }

  try {
    return res.status(200).json(await service.login({ idToken, name, deviceName }));
  } catch (err) {
    if (err instanceof PhoneLoginError) {
      return res.status(422).json({ msg: err.message, code: err.code });
    }
    if (err instanceof FirebaseTokenError) {
      return res.status(TOKEN_ERROR_STATUS[err.code] ?? 401).json({ msg: err.message, code: err.code });
    }
    console.error("Phone login error:", err);
    return res.status(500).json({ msg: "Couldn't log you in. Please try again.", code: "SERVER_ERROR" });
  }
};

export const phoneLogin = createPhoneLoginHandler();
