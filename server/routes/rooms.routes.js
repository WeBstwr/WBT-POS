import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import requireModule from "../middlewares/requireModule.js";
import { create, list, remove, setHousekeeping, update } from "../controllers/rooms.controllers.js";

const router = Router();
const anyone = [requireBusiness(), requireModule("rooms")];
const mgmt = [requireBusiness("OWNER", "MANAGER"), requireModule("rooms")];
router.use(verifyToken);
router.get("/", anyone, list);
router.post("/", mgmt, create);
router.patch("/:id/housekeeping", anyone, setHousekeeping);
router.patch("/:id", mgmt, update);
router.delete("/:id", mgmt, remove);
export default router;
