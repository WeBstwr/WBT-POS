import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import { archive, create, list, update } from "../controllers/products.controllers.js";

const router = Router();
const mgmt = requireBusiness("OWNER", "MANAGER");
router.use(verifyToken);
router.get("/", requireBusiness(), list);
router.post("/", mgmt, create);
router.patch("/:id", mgmt, update);
router.delete("/:id", mgmt, archive);
export default router;
