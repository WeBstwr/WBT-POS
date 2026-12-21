import prisma from "../utils/prisma.js";

// Requires the token to point at a business the user is an active member of.
// Role comes from the database on every request, so disabling staff takes effect at once.
// Pass roles to limit the route, e.g. requireBusiness("OWNER", "MANAGER").
const requireBusiness =
  (...roles) =>
  async (req, res, next) => {
    try {
      const businessId = req.session?.businessId;
      if (!businessId) {
        return res.status(400).json({ success: false, message: "Choose a business first." });
      }
      const membership = await prisma.membership.findUnique({
        where: { userId_businessId: { userId: req.user.id, businessId } },
        include: { business: true },
      });
      if (!membership || !membership.active) {
        return res.status(403).json({ success: false, message: "You no longer have access to this business." });
      }
      if (roles.length && !roles.includes(membership.role)) {
        return res.status(403).json({ success: false, message: "You don't have permission to do that." });
      }
      req.business = membership.business;
      req.role = membership.role;
      next();
    } catch (e) {
      next(e);
    }
  };

export default requireBusiness;
