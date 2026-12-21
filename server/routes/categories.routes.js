import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import { create, list, remove, rename } from "../controllers/categories.controllers.js";

const router = Router();
const mgmt = requireBusiness("OWNER", "MANAGER");
router.use(verifyToken);
router.get("/", requireBusiness(), list);
router.post("/", mgmt, create);
router.patch("/:id", mgmt, rename);
router.delete("/:id", mgmt, remove);
export default router;
