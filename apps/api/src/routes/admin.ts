import {
  AdminJobsListQuerySchema,
  AssignmentsListQuerySchema,
  AuditEventsQuerySchema,
  buildCreateUserRequestSchema,
  buildResetUserPasswordRequestSchema,
  CoursesListQuerySchema,
  CreateCourseRequestSchema,
  CreateProviderConfigRequestSchema,
  CreateSemesterRequestSchema,
  CreateStudentEnrollmentRequestSchema,
  CreateSubjectRequestSchema,
  CreateTeacherAssignmentRequestSchema,
  EnrollmentsListQuerySchema,
  SemestersListQuerySchema,
  SubjectsListQuerySchema,
  UpdateCourseRequestSchema,
  UpdateProviderConfigRequestSchema,
  UpdateSemesterRequestSchema,
  UpdateStudentEnrollmentRequestSchema,
  UpdateSubjectRequestSchema,
  UpdateUserRequestSchema,
  UsersListQuerySchema,
} from "@slate/contracts";
import { Router } from "express";
import { getClientMeta, parseUuidParam, sendSuccess } from "../lib/http.js";
import { requireRole } from "../middleware/auth.js";
import type { AcademicsService } from "../services/academics-service.js";
import type { AuditService } from "../services/audit-service.js";
import type { HealthService } from "../services/health-service.js";
import type { ProcessingService } from "../services/processing-service.js";
import type { ProvidersNotificationsService } from "../services/providers-notifications-service.js";
import type { ShareRecycleService } from "../services/share-recycle-service.js";

export function createAdminRouter(deps: {
  auditService: AuditService;
  healthService: HealthService;
  academicsService: AcademicsService;
  processingService?: ProcessingService;
  shareRecycleService?: ShareRecycleService;
  providersNotificationsService?: ProvidersNotificationsService;
  passwordMinLength: number;
}): Router {
  const router = Router();
  const createUserSchema = buildCreateUserRequestSchema(deps.passwordMinLength);
  const resetPasswordSchema = buildResetUserPasswordRequestSchema(deps.passwordMinLength);

  router.use(requireRole("ADMIN"));

  router.get("/system/health", async (req, res, next) => {
    try {
      const health = await deps.healthService.getAdminSystemHealth();
      sendSuccess(req, res, health, health.status === "ok" ? 200 : 503);
    } catch (error) {
      next(error);
    }
  });

  router.get("/audit-events", async (req, res, next) => {
    try {
      const query = AuditEventsQuerySchema.parse(req.query);
      const result = await deps.auditService.listEvents(query);
      sendSuccess(req, res, result);
    } catch (error) {
      next(error);
    }
  });

  router.get("/users", async (req, res, next) => {
    try {
      const query = UsersListQuerySchema.parse(req.query);
      const items = await deps.academicsService.listUsers(query);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  router.post("/users", async (req, res, next) => {
    try {
      const payload = createUserSchema.parse(req.body);
      const user = await deps.academicsService.createUser(
        req.auth!.user,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, user, 201);
    } catch (error) {
      next(error);
    }
  });

  router.patch("/users/:userId", async (req, res, next) => {
    try {
      const userId = parseUuidParam(req.params.userId);
      const payload = UpdateUserRequestSchema.parse(req.body);
      const updated = await deps.academicsService.updateUser(
        req.auth!.user,
        userId,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, updated);
    } catch (error) {
      next(error);
    }
  });

  router.post("/users/:userId/reset-password", async (req, res, next) => {
    try {
      const userId = parseUuidParam(req.params.userId);
      const payload = resetPasswordSchema.parse(req.body);
      const updated = await deps.academicsService.resetUserPassword(
        req.auth!.user,
        userId,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, updated);
    } catch (error) {
      next(error);
    }
  });

  router.get("/courses", async (req, res, next) => {
    try {
      const query = CoursesListQuerySchema.parse(req.query);
      const items = await deps.academicsService.listCourses(query);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  router.post("/courses", async (req, res, next) => {
    try {
      const payload = CreateCourseRequestSchema.parse(req.body);
      const course = await deps.academicsService.createCourse(
        req.auth!.user,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, course, 201);
    } catch (error) {
      next(error);
    }
  });

  router.patch("/courses/:courseId", async (req, res, next) => {
    try {
      const courseId = parseUuidParam(req.params.courseId);
      const payload = UpdateCourseRequestSchema.parse(req.body);
      const course = await deps.academicsService.updateCourse(
        req.auth!.user,
        courseId,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, course);
    } catch (error) {
      next(error);
    }
  });

  router.get("/semesters", async (req, res, next) => {
    try {
      const query = SemestersListQuerySchema.parse(req.query);
      const items = await deps.academicsService.listSemesters(query);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  router.post("/semesters", async (req, res, next) => {
    try {
      const payload = CreateSemesterRequestSchema.parse(req.body);
      const semester = await deps.academicsService.createSemester(
        req.auth!.user,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, semester, 201);
    } catch (error) {
      next(error);
    }
  });

  router.patch("/semesters/:semesterId", async (req, res, next) => {
    try {
      const semesterId = parseUuidParam(req.params.semesterId);
      const payload = UpdateSemesterRequestSchema.parse(req.body);
      const semester = await deps.academicsService.updateSemester(
        req.auth!.user,
        semesterId,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, semester);
    } catch (error) {
      next(error);
    }
  });

  router.get("/subjects", async (req, res, next) => {
    try {
      const query = SubjectsListQuerySchema.parse(req.query);
      const items = await deps.academicsService.listSubjects(query);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  router.post("/subjects", async (req, res, next) => {
    try {
      const payload = CreateSubjectRequestSchema.parse(req.body);
      const subject = await deps.academicsService.createSubject(
        req.auth!.user,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, subject, 201);
    } catch (error) {
      next(error);
    }
  });

  router.patch("/subjects/:subjectId", async (req, res, next) => {
    try {
      const subjectId = parseUuidParam(req.params.subjectId);
      const payload = UpdateSubjectRequestSchema.parse(req.body);
      const subject = await deps.academicsService.updateSubject(
        req.auth!.user,
        subjectId,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, subject);
    } catch (error) {
      next(error);
    }
  });

  router.get("/assignments", async (req, res, next) => {
    try {
      const query = AssignmentsListQuerySchema.parse(req.query);
      const items = await deps.academicsService.listTeacherAssignments(query);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  router.post("/users/:userId/assignments", async (req, res, next) => {
    try {
      const teacherId = parseUuidParam(req.params.userId);
      const payload = CreateTeacherAssignmentRequestSchema.parse(req.body);
      const assignment = await deps.academicsService.assignTeacher(
        req.auth!.user,
        teacherId,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, assignment, 201);
    } catch (error) {
      next(error);
    }
  });

  router.delete("/assignments/:assignmentId", async (req, res, next) => {
    try {
      const assignmentId = parseUuidParam(req.params.assignmentId);
      await deps.academicsService.unassignTeacher(req.auth!.user, assignmentId, getClientMeta(req));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  router.get("/enrollments", async (req, res, next) => {
    try {
      const query = EnrollmentsListQuerySchema.parse(req.query);
      const items = await deps.academicsService.listStudentEnrollments(query);
      sendSuccess(req, res, { items });
    } catch (error) {
      next(error);
    }
  });

  router.post("/students/:userId/enrollments", async (req, res, next) => {
    try {
      const studentId = parseUuidParam(req.params.userId);
      const payload = CreateStudentEnrollmentRequestSchema.parse(req.body);
      const enrollment = await deps.academicsService.enrollStudent(
        req.auth!.user,
        studentId,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, enrollment, 201);
    } catch (error) {
      next(error);
    }
  });

  router.patch("/enrollments/:enrollmentId", async (req, res, next) => {
    try {
      const enrollmentId = parseUuidParam(req.params.enrollmentId);
      const payload = UpdateStudentEnrollmentRequestSchema.parse(req.body);
      const enrollment = await deps.academicsService.updateStudentEnrollment(
        req.auth!.user,
        enrollmentId,
        payload,
        getClientMeta(req),
      );
      sendSuccess(req, res, enrollment);
    } catch (error) {
      next(error);
    }
  });

  router.delete("/enrollments/:enrollmentId", async (req, res, next) => {
    try {
      const enrollmentId = parseUuidParam(req.params.enrollmentId);
      await deps.academicsService.removeStudentEnrollment(
        req.auth!.user,
        enrollmentId,
        getClientMeta(req),
      );
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  if (deps.processingService) {
    const processingService = deps.processingService;

    router.get("/jobs", async (req, res, next) => {
      try {
        const query = AdminJobsListQuerySchema.parse(req.query);
        const items = await processingService.listAdminJobs(query);
        sendSuccess(req, res, { items });
      } catch (error) {
        next(error);
      }
    });

    router.get("/jobs/:runId", async (req, res, next) => {
      try {
        const runId = parseUuidParam(req.params.runId);
        const job = await processingService.getAdminJob(runId);
        sendSuccess(req, res, job);
      } catch (error) {
        next(error);
      }
    });

    router.post("/jobs/:runId/retry", async (req, res, next) => {
      try {
        const runId = parseUuidParam(req.params.runId);
        const state = await processingService.retryAdminJob(
          req.auth!.user,
          runId,
          getClientMeta(req),
        );
        sendSuccess(req, res, state, 202);
      } catch (error) {
        next(error);
      }
    });
  }

  if (deps.shareRecycleService) {
    const shareRecycleService = deps.shareRecycleService;
    router.post("/lectures/:lectureId/purge", async (req, res, next) => {
      try {
        const lectureId = parseUuidParam(req.params.lectureId);
        await shareRecycleService.purgeExpiredLectureAdmin(
          req.auth!.user,
          lectureId,
          getClientMeta(req),
        );
        res.status(204).send();
      } catch (error) {
        next(error);
      }
    });
  }

  if (deps.providersNotificationsService) {
    const pns = deps.providersNotificationsService;

    router.get("/providers", async (req, res, next) => {
      try {
        const items = await pns.listProviders(req.auth!.user);
        sendSuccess(req, res, { items });
      } catch (error) {
        next(error);
      }
    });

    router.post("/providers", async (req, res, next) => {
      try {
        const payload = CreateProviderConfigRequestSchema.parse(req.body);
        const created = await pns.createProvider(req.auth!.user, payload, getClientMeta(req));
        sendSuccess(req, res, created, 201);
      } catch (error) {
        next(error);
      }
    });

    router.patch("/providers/:providerConfigId", async (req, res, next) => {
      try {
        const providerConfigId = parseUuidParam(req.params.providerConfigId);
        const payload = UpdateProviderConfigRequestSchema.parse(req.body);
        const updated = await pns.updateProvider(
          req.auth!.user,
          providerConfigId,
          payload,
          getClientMeta(req),
        );
        sendSuccess(req, res, updated);
      } catch (error) {
        next(error);
      }
    });

    router.post("/providers/:providerConfigId/test", async (req, res, next) => {
      try {
        const providerConfigId = parseUuidParam(req.params.providerConfigId);
        const result = await pns.testProvider(req.auth!.user, providerConfigId, getClientMeta(req));
        sendSuccess(req, res, result);
      } catch (error) {
        next(error);
      }
    });
  }

  return router;
}
