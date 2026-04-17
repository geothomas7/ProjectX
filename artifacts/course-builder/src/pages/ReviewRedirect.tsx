import { useEffect } from "react";
import { useLocation, useParams } from "wouter";

export default function ReviewRedirect() {
  const params = useParams();
  const [, setLocation] = useLocation();
  useEffect(() => {
    setLocation(`/course/${params.id}/edit?panel=health`);
  }, [params.id, setLocation]);
  return null;
}
