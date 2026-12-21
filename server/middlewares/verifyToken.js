import prisma from "../utils/prisma.js";
import { readToken } from "../utils/token.js";

// Requires a valid session cookie; loads req.user and req.session.
const verifyToken = async (req, res, next) => {
  try {
    const session = readToken(req);
    if (!session?.userId) {
      return res.status(401).json({ success: false, message: "Please sign in." });
    }
    const user = await prisma.user.findUnique({ where: { id: session.userId } });
    if (!user) return res.status(401).json({ success: false, message: "Please sign in." });
    req.user = user;
    req.session = session;
    next();
  } catch (e) {
    next(e);
  }
};

export default verifyToken;
