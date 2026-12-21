import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import requireModule from "../middlewares/requireModule.js";
import { addItem, close, getOne, list, open, setItemQty, voidTab } from "../controllers/tabs.controllers.js";

const router = Router();
const anyone = [requireBusiness(), requireModule("tabs")];
router.use(verifyToken);
router.get("/", anyone, list);
router.post("/", anyone, open);
router.get("/:id", anyone, getOne);
router.post("/:id/items", anyone, addItem);
router.patch("/:id/items/:itemId", anyone, setItemQty);
router.post("/:id/close", anyone, close);
router.post("/:id/void", requireBusiness("OWNER", "MANAGER"), requireModule("tabs"), voidTab);
export default router;
