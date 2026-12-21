import { Router } from "express";
import verifyToken from "../middlewares/verifyToken.js";
import requireBusiness from "../middlewares/requireBusiness.js";
import requireModule from "../middlewares/requireModule.js";
import {
  addCharges,
  calendar,
  cancel,
  checkInBooking,
  checkOut,
  create,
  getOne,
  list,
  pay,
  removeCharge,
  update,
} from "../controllers/bookings.controllers.js";

const router = Router();
const anyone = [requireBusiness(), requireModule("bookings")];
router.use(verifyToken);
router.get("/", anyone, list);
router.get("/calendar", anyone, calendar);
router.post("/", anyone, create);
router.get("/:id", anyone, getOne);
router.patch("/:id", anyone, update);
router.post("/:id/check-in", anyone, checkInBooking);
router.post("/:id/cancel", anyone, cancel);
router.post("/:id/charges", anyone, addCharges);
router.delete("/:id/charges/:chargeId", requireBusiness("OWNER", "MANAGER"), requireModule("bookings"), removeCharge);
router.post("/:id/pay", anyone, pay);
router.post("/:id/check-out", anyone, checkOut);
export default router;
